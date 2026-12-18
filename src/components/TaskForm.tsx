"use client";

import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/lib/supabase";
import { getLocalStorageItem } from "@/lib/utils";
import {
    RECURRENCE_OPTIONS,
    RECURRENCE_UNITS,
    CUSTOM_RECURRENCE_MODES,
    WEEKDAY_OPTIONS,
    ORDINAL_OPTIONS,
    MONTH_OPTIONS,
    RecurrenceType,
    RecurrenceUnit,
    RecurrenceConfig,
    CustomRecurrenceMode,
    createNextRecurrenceIfNeeded,
    previewNextDueDates,
    formatRecurrenceLabel,
    isCustomProjectId,
    makeCustomProjectId,
    getCustomProjectName,
    formatReminderProjectLabel,
    mergeUniqueLabels,
    mergeReminderTypes,
    getCustomReminderOptions,
    saveCustomReminderOption,
} from "@/lib/taskUtils";
import {
    Save, X, Plus, Trash2, Link2, Paperclip, Upload, Loader2, ChevronDown, Check, Repeat,
    Image as ImageIcon, Mail, PenTool, Eye, Download, FileText
} from "lucide-react";
import {
    AttachmentType,
    EmailMeta,
    ReminderAttachment,
    PendingAttachment,
    DRAWING_ACCEPT,
    ALL_FILES_ACCEPT,
    classifyAttachmentType,
    formatFileSize,
    validateAttachmentSize,
    uploadReminderAttachment,
    deleteReminderAttachment,
    fetchReminderAttachments,
    downloadAttachment,
    isPreviewableImage,
} from "@/lib/reminderAttachments";
import DrawingCanvasModal from "@/components/DrawingCanvasModal";
import EmailAttachModal from "@/components/EmailAttachModal";
import AttachmentPreviewModal from "@/components/AttachmentPreviewModal";

const TASK_STATUSES = ["Pendiente", "En Proceso", "Esperando Respuesta", "Completado", "Cancelado"];
const SUBPROJECT_OPTIONS = ["Diseño", "Construcción", "Facturación", "Utilities", "Permisos", "Semáforos", "Administrativo", "Legal", "Otro"];
const COMMON_TAGS = ["Cliente", "Facturación", "Utilidades", "Diseño", "Permisos", "Construcción", "Inspector", "Municipio", "ACT", "FHWA", "Subcontratista", "Contrato", "Reclamación"];
const REMINDER_OPTIONS = [
    { label: "El mismo día", value: "0" },
    { label: "1 día antes", value: "1" },
    { label: "3 días antes", value: "3" },
    { label: "1 semana antes", value: "7" },
    { label: "Fecha personalizada", value: "custom" },
];

type Project = { id: string; name: string; num_act: string };
type ReminderLink = { label: string; url: string };

type FormData = {
    title: string;
    description: string;
    project_id: string;
    project_ids: string[];
    subproject: string;
    urgency: number;
    type: string;
    status: string;
    due_date: string;
    due_time: string;
    reminder_option: string;
    reminder_custom_date: string;
    recurrence_type: RecurrenceType;
    recurrence_interval: number;
    recurrence_unit: RecurrenceUnit;
    recurrence_end_date: string;
    recurrence_config: RecurrenceConfig;
    tags: string[];
    assignees: string[];
    links: ReminderLink[];
};

const emptyForm: FormData = {
    title: "", description: "", project_id: "", project_ids: [], subproject: "",
    urgency: 2, type: "Seguimiento", status: "Pendiente",
    due_date: "", due_time: "", reminder_option: "1",
    reminder_custom_date: "",
    recurrence_type: "none",
    recurrence_interval: 1,
    recurrence_unit: "days",
    recurrence_end_date: "",
    recurrence_config: { mode: "interval" },
    tags: [], assignees: [], links: [],
};

type Props = {
    reminderId?: string | null;
    onSaved: () => void;
    onCancel: () => void;
};

export function parseAssignee(assigneeStr: string): { name: string; email: string } {
    if (!assigneeStr) return { name: "", email: "" };
    const match = assigneeStr.match(/^(.*?)\s*<([^>]+)>$/);
    if (match) {
        return { name: match[1].trim(), email: match[2].trim() };
    }
    return { name: assigneeStr.trim(), email: "" };
}

export default function TaskForm({ reminderId, onSaved, onCancel }: Props) {
    const [form, setForm] = useState<FormData>(emptyForm);
    const [projects, setProjects] = useState<Project[]>([]);
    const [customProjects, setCustomProjects] = useState<string[]>([]);
    const [customTypes, setCustomTypes] = useState<string[]>([]);
    const [showNewProjectInput, setShowNewProjectInput] = useState(false);
    const [newProjectName, setNewProjectName] = useState("");
    const [showNewTypeInput, setShowNewTypeInput] = useState(false);
    const [newTypeName, setNewTypeName] = useState("");
    const [projectUsers, setProjectUsers] = useState<{ name: string; email: string }[]>([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [newTag, setNewTag] = useState("");
    const [newAssigneeName, setNewAssigneeName] = useState("");
    const [newAssigneeEmail, setNewAssigneeEmail] = useState("");
    const [newLink, setNewLink] = useState<ReminderLink>({ label: "", url: "" });
    const [comments, setComments] = useState<any[]>([]);
    const [newComment, setNewComment] = useState("");
    const [attachments, setAttachments] = useState<ReminderAttachment[]>([]);
    const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
    const [uploadingFile, setUploadingFile] = useState(false);
    const [isDraggingFiles, setIsDraggingFiles] = useState(false);
    const [isDrawingModalOpen, setIsDrawingModalOpen] = useState(false);
    const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
    const [previewAttachment, setPreviewAttachment] = useState<ReminderAttachment | null>(null);
    const [isProjectDropdownOpen, setIsProjectDropdownOpen] = useState(false);

    useEffect(() => {
        return () => {
            pendingAttachments.forEach(item => {
                if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
            });
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const toggleProjectSelect = (pId: string) => {
        setForm(prev => {
            const exists = prev.project_ids.includes(pId);
            const updated = exists ? prev.project_ids.filter(id => id !== pId) : [...prev.project_ids, pId];
            const firstReal = updated.find(id => !isCustomProjectId(id)) || "";
            return {
                ...prev,
                project_ids: updated,
                project_id: firstReal,
            };
        });
    };

    const clearProjectSelect = () => {
        setForm(prev => ({
            ...prev,
            project_ids: [],
            project_id: "",
        }));
    };

    const getCurrentUserIdentity = async (): Promise<{ userName: string; userEmail: string }> => {
        const registrationStr = getLocalStorageItem("pact_registration");
        let userName = "Usuario";
        let userEmail = "";
        try {
            const parsed = JSON.parse(registrationStr || "{}");
            userName = parsed.name || "Usuario";
            userEmail = parsed.email || "";
        } catch {}

        if (!userEmail) {
            const { data: { session } } = await supabase.auth.getSession();
            if (session?.user?.email) {
                userEmail = session.user.email;
                if (userName === "Usuario" && session.user.user_metadata?.name) {
                    userName = session.user.user_metadata.name;
                }
            }
        }
        return { userName, userEmail };
    };

    // Cargar proyectos oficiales y opciones personalizadas (proyectos rápidos y tipos)
    useEffect(() => {
        const fetchProjectsAndOptions = async () => {
            const [projRes, opts] = await Promise.all([
                supabase.from("projects").select("id, name, num_act").order("name"),
                getCustomReminderOptions(),
            ]);
            if (projRes.data) setProjects(projRes.data);
            setCustomProjects(opts.customProjects);
            setCustomTypes(opts.customTypes);
        };
        fetchProjectsAndOptions();
    }, []);

    // Cargar usuarios con acceso al proyecto seleccionado o todos los usuarios registrados
    useEffect(() => {
        const fetchUsers = async () => {
            try {
                if (form.project_id && !isCustomProjectId(form.project_id)) {
                    const { data: memData } = await supabase
                        .from("memberships")
                        .select("user_id, public.users(name, email)")
                        .eq("project_id", form.project_id)
                        .is("revoked_at", null);

                    const list: { name: string; email: string }[] = [];
                    if (memData && memData.length > 0) {
                        memData.forEach((m: any) => {
                            const u = m.public_users || m.users;
                            if (u && u.email) {
                                list.push({
                                    name: u.name || u.email.split("@")[0],
                                    email: u.email,
                                });
                            }
                        });
                    }

                    if (list.length > 0) {
                        setProjectUsers(list);
                        return;
                    }
                }

                // Cargar todos los usuarios registrados en la tabla 'users'
                const { data: allUsers } = await supabase
                    .from("users")
                    .select("name, email")
                    .order("name");

                if (allUsers && allUsers.length > 0) {
                    const list = allUsers
                        .filter((u: any) => u.email)
                        .map((u: any) => ({
                            name: u.name || u.email.split("@")[0],
                            email: u.email,
                        }));
                    setProjectUsers(list);
                } else {
                    setProjectUsers([]);
                }
            } catch (err) {
                console.error("Error al cargar usuarios:", err);
            }
        };
        fetchUsers();
    }, [form.project_id]);

    // Si viene un reminderId, cargar sus datos
    useEffect(() => {
        if (!reminderId) {
            setForm(emptyForm);
            setComments([]);
            setAttachments([]);
            return;
        }
        const load = async () => {
            setLoading(true);
            const [rRes, aRes, lRes, cRes, attList] = await Promise.all([
                supabase.from("reminders").select("*").eq("id", reminderId).single(),
                supabase.from("reminder_assignees").select("*").eq("reminder_id", reminderId),
                supabase.from("reminder_links").select("*").eq("reminder_id", reminderId),
                supabase.from("reminder_comments").select("*").eq("reminder_id", reminderId).order("created_at"),
                fetchReminderAttachments(reminderId),
            ]);
            if (rRes.data) {
                const r = rRes.data;
                const dueDate = r.due_date ? new Date(r.due_date) : null;
                const loadedProjectIds: string[] = Array.isArray(r.project_ids) && r.project_ids.length > 0
                    ? r.project_ids
                    : (r.project_id ? [r.project_id] : []);
                const loadedPrimaryProjectId = loadedProjectIds.find(id => !isCustomProjectId(id))
                    || (r.project_id && !isCustomProjectId(r.project_id) ? r.project_id : "");
                setForm({
                    title: r.title || "",
                    description: r.description || "",
                    project_id: loadedPrimaryProjectId,
                    project_ids: loadedProjectIds,
                    subproject: r.subproject || "",
                    urgency: r.urgency || 2,
                    type: r.type || "Seguimiento",
                    status: r.status || "Pendiente",
                    due_date: dueDate ? dueDate.toISOString().split("T")[0] : "",
                    due_time: dueDate ? dueDate.toTimeString().slice(0, 5) : "",
                    reminder_option: "1",
                    reminder_custom_date: "",
                    recurrence_type: (r.recurrence_type as RecurrenceType) || "none",
                    recurrence_interval: r.recurrence_interval || 1,
                    recurrence_unit: (r.recurrence_unit as RecurrenceUnit) || "days",
                    recurrence_end_date: r.recurrence_end_date ? String(r.recurrence_end_date).split("T")[0] : "",
                    recurrence_config: (r.recurrence_config as RecurrenceConfig) || { mode: "interval" },
                    tags: (r.tags || []).filter((t: string) => !t.startsWith("Resp: ")),
                    assignees: (() => {
                        const fromTable = (aRes.data || []).map((a: any) => {
                            if (a.assignee_email && a.assignee_name && !a.assignee_name.includes("<")) {
                                return `${a.assignee_name} <${a.assignee_email}>`;
                            }
                            return a.assignee_name || a.assignee_email || "";
                        }).filter(Boolean);
                        
                        const fromTags: string[] = [];
                        (r.tags || []).forEach((t: string) => {
                            if (t.startsWith("Resp: ")) {
                                fromTags.push(t.replace("Resp: ", "").trim());
                            }
                        });
                        
                        return Array.from(new Set([...fromTable, ...fromTags]));
                    })(),
                    links: (lRes.data || []).map((l: any) => ({ label: l.label, url: l.url })),
                });
                setComments(cRes.data || []);
                setAttachments(attList || []);
            }
            setLoading(false);
        };
        load();
    }, [reminderId]);

    const setField = (field: keyof FormData, value: any) => setForm(prev => ({ ...prev, [field]: value }));

    const handleAddCustomProject = async (rawName?: string) => {
        const clean = (rawName ?? newProjectName).trim().replace(/\s+/g, " ");
        if (!clean) return;

        // Reutilizar coincidencia exacta si ya existe en proyectos rápidos
        const existingCustom = customProjects.find(p => p.toLowerCase() === clean.toLowerCase());
        const finalName = existingCustom || clean;
        if (!existingCustom) {
            const { userName, userEmail } = await getCurrentUserIdentity();
            await saveCustomReminderOption("project", finalName, userEmail, userName);
            setCustomProjects(prev => mergeUniqueLabels(prev, [finalName]).sort((a, b) => a.localeCompare(b)));
        }

        const customId = makeCustomProjectId(finalName);
        setForm(prev => {
            const already = prev.project_ids.some(id => id.toLowerCase() === customId.toLowerCase());
            if (already) return prev;
            const updated = [...prev.project_ids, customId];
            return {
                ...prev,
                project_ids: updated,
                project_id: updated.find(id => !isCustomProjectId(id)) || "",
            };
        });
        setNewProjectName("");
        setShowNewProjectInput(false);
    };

    const handleAddCustomType = async (rawName?: string) => {
        const clean = (rawName ?? newTypeName).trim().replace(/\s+/g, " ");
        if (!clean) return;

        const allKnown = mergeReminderTypes(customTypes);
        const existingType = allKnown.find(t => t.toLowerCase() === clean.toLowerCase());
        const finalType = existingType || clean;

        if (!existingType) {
            const { userName, userEmail } = await getCurrentUserIdentity();
            await saveCustomReminderOption("type", finalType, userEmail, userName);
            setCustomTypes(prev => mergeUniqueLabels(prev, [finalType]));
        }

        setField("type", finalType);
        setNewTypeName("");
        setShowNewTypeInput(false);
    };

    const addTag = (tag: string) => {
        const t = tag.trim();
        if (t && !form.tags.includes(t)) setField("tags", [...form.tags, t]);
        setNewTag("");
    };
    const removeTag = (t: string) => setField("tags", form.tags.filter(x => x !== t));

    const ensureUserCredentials = async (name: string, email: string, projectId?: string) => {
        const cleanEmail = (email || "").trim().toLowerCase();
        const cleanName = (name || "").trim() || (cleanEmail ? cleanEmail.split("@")[0] : "");
        if (!cleanEmail && !cleanName) return;

        try {
            let userId: string | null = null;

            if (cleanEmail) {
                const { data: existingUser } = await supabase
                    .from("users")
                    .select("id, name")
                    .eq("email", cleanEmail)
                    .maybeSingle();

                if (existingUser) {
                    userId = existingUser.id;
                    if (cleanName && (!existingUser.name || existingUser.name === cleanEmail || existingUser.name.includes("@"))) {
                        await supabase.from("users").update({ name: cleanName }).eq("id", userId);
                    }
                } else {
                    const { data: newUser, error: insErr } = await supabase.from("users").insert({
                        name: cleanName,
                        email: cleanEmail,
                        is_active: true,
                    }).select("id").maybeSingle();

                    if (!insErr && newUser) {
                        userId = newUser.id;
                    } else if (insErr) {
                        console.warn("Aviso guardando usuario en 'users':", insErr);
                    }
                }
            } else if (cleanName) {
                const { data: existingUser } = await supabase
                    .from("users")
                    .select("id")
                    .eq("name", cleanName)
                    .maybeSingle();

                if (existingUser) {
                    userId = existingUser.id;
                } else {
                    const { data: newUser } = await supabase.from("users").insert({
                        name: cleanName,
                        is_active: true,
                    }).select("id").maybeSingle();

                    if (newUser) userId = newUser.id;
                }
            }

            if (projectId && !isCustomProjectId(projectId) && userId) {
                const { data: existingMem } = await supabase
                    .from("memberships")
                    .select("id")
                    .eq("project_id", projectId)
                    .eq("user_id", userId)
                    .maybeSingle();

                if (!existingMem) {
                    await supabase.from("memberships").insert({
                        project_id: projectId,
                        user_id: userId,
                        role: 'USER',
                    });
                }
            }

            // Actualizar lista local de usuarios registrados para el selector
            if (cleanEmail || cleanName) {
                const targetEmail = cleanEmail || cleanName;
                setProjectUsers(prev => {
                    if (!prev.some(u => u.email === targetEmail || (cleanEmail && u.email === cleanEmail))) {
                        return [...prev, { name: cleanName, email: targetEmail }].sort((a, b) => a.name.localeCompare(b.name));
                    }
                    return prev;
                });
            }
        } catch (err) {
            console.error("Error registrando credenciales de responsable:", err);
        }
    };

    const addAssigneeObj = (name: string, email: string) => {
        const cleanName = name.trim();
        const cleanEmail = email.trim();
        if (!cleanName && !cleanEmail) return;
        
        const formattedStr = cleanEmail ? `${cleanName || cleanEmail} <${cleanEmail}>` : cleanName;
        
        if (!form.assignees.includes(formattedStr)) {
            setField("assignees", [...form.assignees, formattedStr]);
        }
    };

    const handleAddManualAssignee = async () => {
        if (!newAssigneeName.trim() && !newAssigneeEmail.trim()) return;
        const name = newAssigneeName.trim();
        const email = newAssigneeEmail.trim();

        addAssigneeObj(name, email);
        await ensureUserCredentials(name, email, form.project_id);

        setNewAssigneeName("");
        setNewAssigneeEmail("");
    };

    const removeAssignee = (a: string) => setField("assignees", form.assignees.filter(x => x !== a));

    const addLink = () => {
        if (newLink.url.trim()) {
            setField("links", [...form.links, { label: newLink.label || newLink.url, url: newLink.url }]);
            setNewLink({ label: "", url: "" });
        }
    };
    const removeLink = (i: number) => setField("links", form.links.filter((_, idx) => idx !== i));

    const handleSave = async () => {
        if (!form.title.trim()) { alert("El título del pendiente es requerido."); return; }
        
        // Auto-agregar responsable si se ingresó texto en los campos manuales sin presionar '+'
        let finalAssignees = [...form.assignees];
        if (newAssigneeName.trim() || newAssigneeEmail.trim()) {
            const cleanName = newAssigneeName.trim();
            const cleanEmail = newAssigneeEmail.trim();
            const formattedStr = cleanEmail ? `${cleanName || cleanEmail} <${cleanEmail}>` : cleanName;
            if (!finalAssignees.includes(formattedStr)) {
                finalAssignees.push(formattedStr);
                setField("assignees", finalAssignees);
            }
            setNewAssigneeName("");
            setNewAssigneeEmail("");
        }

        setSaving(true);
        try {
            const { userName, userEmail } = await getCurrentUserIdentity();

            // Auto-agregar proyecto rápido o tipo nuevo si se dejó texto pendiente
            let finalProjectIds = [...form.project_ids];
            if (newProjectName.trim()) {
                const existingCustom = customProjects.find(p => p.toLowerCase() === newProjectName.trim().replace(/\s+/g, " ").toLowerCase());
                const savedProject = existingCustom || await saveCustomReminderOption("project", newProjectName, userEmail, userName);
                if (savedProject) {
                    const customId = makeCustomProjectId(savedProject);
                    if (!finalProjectIds.some(id => id.toLowerCase() === customId.toLowerCase())) {
                        finalProjectIds.push(customId);
                    }
                    setCustomProjects(prev => mergeUniqueLabels(prev, [savedProject]).sort((a, b) => a.localeCompare(b)));
                }
                setNewProjectName("");
                setShowNewProjectInput(false);
            }

            let finalType = form.type;
            if (newTypeName.trim()) {
                const allKnown = mergeReminderTypes(customTypes);
                const existingType = allKnown.find(t => t.toLowerCase() === newTypeName.trim().replace(/\s+/g, " ").toLowerCase());
                const savedType = existingType || await saveCustomReminderOption("type", newTypeName, userEmail, userName);
                if (savedType) {
                    finalType = savedType;
                    setCustomTypes(prev => mergeUniqueLabels(prev, [savedType]));
                }
                setNewTypeName("");
                setShowNewTypeInput(false);
            }

            // Calcular due_date
            let due_date: string | null = null;
            if (form.due_date) {
                const d = form.due_time ? `${form.due_date}T${form.due_time}:00` : `${form.due_date}T23:59:59`;
                due_date = new Date(d).toISOString();
            }

            // Calcular reminder_date
            let reminder_date: string | null = null;
            if (due_date && form.reminder_option !== "custom") {
                const rd = new Date(due_date);
                rd.setDate(rd.getDate() - parseInt(form.reminder_option));
                reminder_date = rd.toISOString();
            } else if (form.reminder_custom_date) {
                reminder_date = new Date(form.reminder_custom_date + "T08:00:00").toISOString();
            }

            const realProjectIds = finalProjectIds.filter(id => !isCustomProjectId(id));
            const primaryProjectId = realProjectIds.length > 0
                ? realProjectIds[0]
                : (form.project_id && !isCustomProjectId(form.project_id) ? form.project_id : null);
            const payload: any = {
                title: form.title.trim(),
                description: form.description.trim(),
                project_id: primaryProjectId,
                project_ids: finalProjectIds,
                subproject: form.subproject || null,
                urgency: form.urgency,
                type: finalType,
                status: form.status,
                due_date,
                reminder_date,
                recurrence_type: form.recurrence_type || "none",
                recurrence_interval: form.recurrence_type === "custom" ? Math.max(1, Number(form.recurrence_interval) || 1) : 1,
                recurrence_unit: form.recurrence_type === "custom" ? form.recurrence_unit : "days",
                recurrence_end_date: form.recurrence_type !== "none" && form.recurrence_end_date ? form.recurrence_end_date : null,
                recurrence_config:
                    form.recurrence_type === "custom"
                        ? (form.recurrence_config || { mode: "interval" })
                        : form.recurrence_type === "daily"
                            ? { dailyMode: form.recurrence_config?.dailyMode === "weekdays" ? "weekdays" : "all" }
                            : null,
                tags: form.tags,
                created_by: userName,
                user_email: userEmail || null,
                email_sent: false,
                updated_at: new Date().toISOString(),
            };

            let rid = reminderId;
            if (rid) {
                let { error: updateErr } = await supabase.from("reminders").update(payload).eq("id", rid);
                if (updateErr && (updateErr.message?.includes("user_email") || updateErr.code === "PGRST204")) {
                    delete payload.user_email;
                    delete payload.email_sent;
                    const res = await supabase.from("reminders").update(payload).eq("id", rid);
                    updateErr = res.error;
                }
                if (updateErr) throw updateErr;

                // Limpiar y re-insertar relacionados
                await Promise.all([
                    supabase.from("reminder_assignees").delete().eq("reminder_id", rid),
                    supabase.from("reminder_links").delete().eq("reminder_id", rid),
                ]);
            } else {
                let { data: newR, error: insertErr } = await supabase.from("reminders").insert(payload).select().single();
                if (insertErr && (insertErr.message?.includes("user_email") || insertErr.code === "PGRST204")) {
                    delete payload.user_email;
                    delete payload.email_sent;
                    const res = await supabase.from("reminders").insert(payload).select().single();
                    newR = res.data;
                    insertErr = res.error;
                }
                if (insertErr) throw insertErr;
                rid = newR?.id;
            }

            if (rid) {
                if (finalAssignees.length > 0) {
                    // Guardar credenciales de responsables no registrados en la tabla users / memberships para uso futuro
                    for (const aStr of finalAssignees) {
                        const parsed = parseAssignee(aStr);
                        await ensureUserCredentials(parsed.name, parsed.email, primaryProjectId || undefined);
                    }

                    const assigneesPayload = finalAssignees.map(aStr => ({
                        reminder_id: rid,
                        assignee_name: aStr,
                    }));
                    
                    const { error: assErr } = await supabase.from("reminder_assignees").insert(assigneesPayload);
                    if (assErr) {
                        console.warn("Aviso en reminder_assignees (RLS o esquema):", assErr);
                        // Respaldar asignados en etiquetas del pendiente para superar bloqueo de RLS
                        const respTags = finalAssignees.map(a => `Resp: ${a}`);
                        const cleanTags = form.tags.filter(t => !t.startsWith("Resp: "));
                        const combinedTags = Array.from(new Set([...cleanTags, ...respTags]));
                        await supabase.from("reminders").update({ tags: combinedTags }).eq("id", rid);
                    }
                }
                if (form.links.length > 0) {
                    const { error: linkErr } = await supabase.from("reminder_links").insert(form.links.map(l => ({ reminder_id: rid, label: l.label, url: l.url })));
                    if (linkErr) console.error("Error al guardar enlaces:", linkErr);
                }

                // Subir archivos/dibujos/emails adjuntados antes de crear el pendiente
                if (pendingAttachments.length > 0) {
                    const uploadErrors: string[] = [];
                    for (const pending of pendingAttachments) {
                        try {
                            await uploadReminderAttachment(rid, pending.file, userName, {
                                attachmentType: pending.attachmentType,
                                emailMeta: pending.emailMeta || null,
                            });
                            if (pending.previewUrl) URL.revokeObjectURL(pending.previewUrl);
                        } catch (attErr: any) {
                            console.error("Error subiendo adjunto:", attErr);
                            uploadErrors.push(`${pending.file.name}: ${attErr?.message || "Error"}`);
                        }
                    }
                    setPendingAttachments([]);
                    if (uploadErrors.length > 0) {
                        alert(`El pendiente se guardó, pero algunos adjuntos no pudieron subirse:\n${uploadErrors.join("\n")}`);
                    }
                }

                // Notificar por correo electrónico de inmediato a los responsables asignados
                if (finalAssignees.length > 0) {
                    const recipients: string[] = [];
                    finalAssignees.forEach(aStr => {
                        const parsed = parseAssignee(aStr);
                        if (parsed.email) recipients.push(parsed.email);
                    });

                    const uniqueRecipients = Array.from(new Set(recipients));
                    const urgencyLabel = form.urgency === 1 ? '🔴 Alta' : form.urgency === 2 ? '🟡 Media' : '🔵 Baja';
                    const appOrigin = typeof window !== "undefined" && window.location.origin ? window.location.origin : "https://act-m2-a.vercel.app";
                    const directTaskUrl = `${appOrigin}/?openTask=${rid}`;

                    for (const recipient of uniqueRecipients) {
                        const emailData = {
                            to: recipient,
                            subject: `📌 NUEVO PENDIENTE ASIGNADO: ${form.title}`,
                            text: `Hola,\n\nSe te ha asignado un pendiente en el Programa ACT por ${userName}:\n\n- Pendiente: ${form.title}\n- Urgencia: ${urgencyLabel}\n- Fecha de Vencimiento: ${form.due_date || 'Sin fecha'}\n- Estado: ${form.status}\n\nPara revisar o responder este pendiente en PACT, ingresa al siguiente enlace:\n${directTaskUrl}`,
                            html: `
                                <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
                                    <div style="background-color: #2563eb; padding: 20px; text-align: center;">
                                        <h2 style="color: white; margin: 0;">📌 Asignación de Pendiente / Recordatorio</h2>
                                    </div>
                                    <div style="padding: 30px;">
                                        <p>Hola,</p>
                                        <p>Se te ha asignado un pendiente en el sistema <strong>Programa ACT</strong> por <strong>${userName}</strong>.</p>
                                        <div style="background-color: #f8fafc; padding: 15px; border-left: 4px solid #2563eb; margin: 20px 0;">
                                            <p style="margin: 0 0 5px 0;"><strong>Pendiente:</strong> ${form.title}</p>
                                            <p style="margin: 0 0 5px 0;"><strong>Creado por:</strong> ${userName}</p>
                                            <p style="margin: 0 0 5px 0;"><strong>Urgencia:</strong> ${form.urgency === 1 ? '🔴 Alta' : form.urgency === 2 ? '🟡 Media' : '🔵 Baja'}</p>
                                            <p style="margin: 0 0 5px 0;"><strong>Fecha de Vencimiento:</strong> ${form.due_date || 'Sin fecha'}</p>
                                            <p style="margin: 0; color: #475569;"><strong>Estado:</strong> ${form.status}</p>
                                        </div>
                                        <div style="text-align: center; margin: 25px 0;">
                                            <a href="${directTaskUrl}" target="_blank" style="background-color: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 14px; display: inline-block;">
                                                🔗 Ver Pendiente en PACT
                                            </a>
                                        </div>
                                        <p style="font-size: 12px; color: #64748b; text-align: center;">Si el botón no funciona, copia y pega esta dirección en tu navegador:<br><a href="${directTaskUrl}">${directTaskUrl}</a></p>
                                    </div>
                                </div>
                            `,
                        };

                        try {
                            const api = typeof window !== "undefined" ? (window as any).electronAPI : null;
                            if (api?.sendEmail) {
                                await api.sendEmail(emailData);
                            } else {
                                await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/send-email`, {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify(emailData)
                                });
                            }
                        } catch (err) {
                            console.error(`Fallo al enviar correo a ${recipient}:`, err);
                        }
                    }
                }
            }
            if (rid && form.status === "Completado" && form.recurrence_type !== "none") {
                await createNextRecurrenceIfNeeded(rid);
            }
            alert("Pendiente guardado exitosamente");
            onSaved();
        } catch (err: any) {
            console.error("Error guardando pendiente:", err);
            alert("Error al guardar pendiente: " + (err.message || JSON.stringify(err)));
        } finally {
            setSaving(false);
        }
    };

    const handleAddComment = async () => {
        if (!newComment.trim() || !reminderId) return;
        const registrationStr = getLocalStorageItem("pact_registration");
        let userName = "Usuario";
        try { userName = JSON.parse(registrationStr || "{}").name || "Usuario"; } catch {}
        const { data } = await supabase.from("reminder_comments").insert({
            reminder_id: reminderId,
            user_name: userName,
            comment: newComment.trim(),
        }).select().single();
        if (data) setComments(prev => [...prev, data]);
        setNewComment("");
    };

    const processAddedFiles = async (
        files: File[],
        forcedType?: AttachmentType,
        emailMeta?: EmailMeta | null
    ) => {
        if (!files || files.length === 0) return;

        const validFiles: File[] = [];
        for (const f of files) {
            const sizeErr = validateAttachmentSize(f);
            if (sizeErr) {
                alert(sizeErr);
            } else {
                validFiles.push(f);
            }
        }
        if (validFiles.length === 0) return;

        if (!reminderId) {
            // Pendiente nuevo: guardar en cola local hasta que se guarde el pendiente
            const queued: PendingAttachment[] = validFiles.map(file => {
                const attachmentType = forcedType || classifyAttachmentType(file.name, file.type);
                const previewUrl = isPreviewableImage(file.name, file.type)
                    ? URL.createObjectURL(file)
                    : undefined;
                return {
                    tempId: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                    file,
                    attachmentType,
                    emailMeta: emailMeta || null,
                    previewUrl,
                };
            });
            setPendingAttachments(prev => [...prev, ...queued]);
            return;
        }

        // Pendiente existente: subir de inmediato a Supabase
        setUploadingFile(true);
        try {
            const { userName } = await getCurrentUserIdentity();
            const uploaded: ReminderAttachment[] = [];
            for (const file of validFiles) {
                const attachmentType = forcedType || classifyAttachmentType(file.name, file.type);
                const att = await uploadReminderAttachment(reminderId, file, userName, {
                    attachmentType,
                    emailMeta: emailMeta || null,
                });
                uploaded.push(att);
            }
            if (uploaded.length > 0) {
                setAttachments(prev => [...prev, ...uploaded]);
            }
        } catch (err: any) {
            alert("Error al subir adjunto: " + (err?.message || "Error desconocido"));
        } finally {
            setUploadingFile(false);
        }
    };

    const handleFileUpload = async (
        e: React.ChangeEvent<HTMLInputElement>,
        forcedType?: AttachmentType
    ) => {
        const files = Array.from(e.target.files || []);
        e.target.value = "";
        await processAddedFiles(files, forcedType);
    };

    const handleDropFiles = async (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingFiles(false);
        const files = Array.from(e.dataTransfer?.files || []);
        await processAddedFiles(files);
    };

    const handlePasteIntoAttachments = async (e: React.ClipboardEvent<HTMLDivElement>) => {
        const items = Array.from(e.clipboardData?.items || []);
        const imageFiles: File[] = [];
        for (const item of items) {
            if (item.kind === "file") {
                const file = item.getAsFile();
                if (file) {
                    const renamed = file.name === "image.png" || !file.name
                        ? new File([file], `captura_${Date.now()}.png`, { type: file.type || "image/png" })
                        : file;
                    imageFiles.push(renamed);
                }
            }
        }
        if (imageFiles.length > 0) {
            e.preventDefault();
            await processAddedFiles(imageFiles);
        }
    };

    const handleRemovePendingAttachment = (tempId: string) => {
        setPendingAttachments(prev => {
            const target = prev.find(p => p.tempId === tempId);
            if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
            return prev.filter(p => p.tempId !== tempId);
        });
    };

    const handleDeleteSavedAttachment = async (att: ReminderAttachment) => {
        if (!confirm(`¿Seguro que desea eliminar "${att.file_name}"?`)) return;
        try {
            await deleteReminderAttachment(att);
            setAttachments(prev => prev.filter(x => x.id !== att.id));
        } catch (err: any) {
            alert("No se pudo eliminar el adjunto: " + (err?.message || "Error desconocido"));
        }
    };

    const availableCustomProjects = mergeUniqueLabels(
        customProjects,
        form.project_ids.filter(isCustomProjectId).map(getCustomProjectName)
    ).sort((a, b) => a.localeCompare(b));
    const typeOptions = mergeReminderTypes(
        form.type ? mergeUniqueLabels(customTypes, [form.type]) : customTypes
    );

    const urgencyColor = form.urgency === 1 ? "bg-red-500" : form.urgency === 2 ? "bg-amber-400" : "bg-sky-500";

    if (loading) return <div className="flex justify-center p-12"><Loader2 className="animate-spin text-blue-500" size={32} /></div>;

    return (
        <div className="space-y-6 pb-20">
            {/* Título */}
            <div>
                <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Pendiente *</label>
                <input
                    type="text"
                    placeholder="Describe la acción requerida..."
                    className="w-full px-4 py-3 text-base font-semibold rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none transition-colors"
                    value={form.title}
                    onChange={e => setField("title", e.target.value)}
                />
            </div>

            {/* Descripción */}
            <div>
                <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Descripción Detallada</label>
                <textarea
                    rows={4}
                    placeholder="Contexto, detalles, historial..."
                    className="w-full px-4 py-3 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none transition-colors resize-none text-sm"
                    value={form.description}
                    onChange={e => setField("description", e.target.value)}
                />
            </div>

            {/* Fila: Proyecto + Área */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="relative">
                    <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Proyecto (1 o más)</label>
                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={() => setIsProjectDropdownOpen(!isProjectDropdownOpen)}
                            className="flex-1 min-w-0 text-left px-3 py-2.5 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm flex items-center justify-between transition-colors"
                        >
                            <span className="truncate">
                                {form.project_ids.length === 0
                                    ? "General / No asociado"
                                    : form.project_ids.length === 1
                                        ? (formatReminderProjectLabel(form.project_ids[0], projects, true) || "1 Proyecto seleccionado")
                                        : `${form.project_ids.length} Proyectos (${form.project_ids.map(id => formatReminderProjectLabel(id, projects, false)).filter(Boolean).join(", ")})`
                                }
                            </span>
                            <ChevronDown className={`w-4 h-4 text-slate-400 ml-2 flex-shrink-0 transition-transform ${isProjectDropdownOpen ? "rotate-180" : ""}`} />
                        </button>
                        <button
                            type="button"
                            onClick={() => { setShowNewProjectInput(prev => !prev); setIsProjectDropdownOpen(false); }}
                            title="Añadir proyecto rápido para pendientes"
                            className={`px-3 py-2.5 rounded-xl border-2 text-sm font-bold transition-colors flex items-center justify-center shrink-0 ${
                                showNewProjectInput
                                    ? "bg-blue-600 text-white border-blue-600"
                                    : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-blue-600 hover:border-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/30"
                            }`}
                        >
                            <Plus size={16} />
                        </button>
                    </div>

                    {showNewProjectInput && (
                        <div className="mt-2 flex gap-2">
                            <input
                                type="text"
                                autoFocus
                                placeholder="Nombre del proyecto rápido..."
                                className="flex-1 min-w-0 px-3 py-2 rounded-xl border-2 border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-900 outline-none text-sm focus:border-blue-500"
                                value={newProjectName}
                                onChange={e => setNewProjectName(e.target.value)}
                                onKeyDown={e => {
                                    if (e.key === "Enter") {
                                        e.preventDefault();
                                        handleAddCustomProject();
                                    } else if (e.key === "Escape") {
                                        setShowNewProjectInput(false);
                                        setNewProjectName("");
                                    }
                                }}
                            />
                            <button
                                type="button"
                                onClick={() => handleAddCustomProject()}
                                disabled={!newProjectName.trim()}
                                className="px-3 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-blue-700 transition-colors disabled:opacity-40 flex items-center gap-1 shrink-0"
                            >
                                <Check size={14} /> Agregar
                            </button>
                            <button
                                type="button"
                                onClick={() => { setShowNewProjectInput(false); setNewProjectName(""); }}
                                className="px-2.5 py-2 border-2 border-slate-200 dark:border-slate-700 text-slate-500 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
                                title="Cancelar"
                            >
                                <X size={14} />
                            </button>
                        </div>
                    )}

                    {isProjectDropdownOpen && (
                        <>
                            <div className="fixed inset-0 z-40" onClick={() => setIsProjectDropdownOpen(false)} />
                            <div className="absolute z-50 left-0 right-0 mt-1 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-xl shadow-xl max-h-64 overflow-y-auto p-1.5">
                                <div
                                    onClick={() => { clearProjectSelect(); setIsProjectDropdownOpen(false); }}
                                    className={`px-3 py-2 text-sm rounded-lg cursor-pointer flex items-center justify-between hover:bg-slate-100 dark:hover:bg-slate-800 ${form.project_ids.length === 0 ? "font-bold text-blue-600 bg-blue-50 dark:bg-blue-950/40" : "text-slate-700 dark:text-slate-300"}`}
                                >
                                    <span>General / No asociado</span>
                                    {form.project_ids.length === 0 && <Check className="w-4 h-4 text-blue-600" />}
                                </div>

                                {availableCustomProjects.length > 0 && (
                                    <>
                                        <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                                        <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                            Proyectos rápidos (Pendientes)
                                        </div>
                                        {availableCustomProjects.map(cpName => {
                                            const customId = makeCustomProjectId(cpName);
                                            const isSelected = form.project_ids.includes(customId);
                                            return (
                                                <div
                                                    key={customId}
                                                    onClick={() => toggleProjectSelect(customId)}
                                                    className={`px-3 py-2 text-sm rounded-lg cursor-pointer flex items-center justify-between hover:bg-slate-100 dark:hover:bg-slate-800 mb-0.5 ${isSelected ? "font-semibold text-blue-600 bg-blue-50 dark:bg-blue-950/40" : "text-slate-700 dark:text-slate-300"}`}
                                                >
                                                    <span className="truncate flex items-center gap-1.5">
                                                        <span className="truncate">{cpName}</span>
                                                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 shrink-0">
                                                            Rápido
                                                        </span>
                                                    </span>
                                                    <input
                                                        type="checkbox"
                                                        checked={isSelected}
                                                        onChange={() => {}}
                                                        className="w-4 h-4 accent-blue-600 rounded cursor-pointer ml-2 flex-shrink-0"
                                                    />
                                                </div>
                                            );
                                        })}
                                    </>
                                )}

                                <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                                {availableCustomProjects.length > 0 && projects.length > 0 && (
                                    <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                        Proyectos PACT
                                    </div>
                                )}
                                {projects.map(p => {
                                    const isSelected = form.project_ids.includes(p.id);
                                    return (
                                        <div
                                            key={p.id}
                                            onClick={() => toggleProjectSelect(p.id)}
                                            className={`px-3 py-2 text-sm rounded-lg cursor-pointer flex items-center justify-between hover:bg-slate-100 dark:hover:bg-slate-800 mb-0.5 ${isSelected ? "font-semibold text-blue-600 bg-blue-50 dark:bg-blue-950/40" : "text-slate-700 dark:text-slate-300"}`}
                                        >
                                            <span className="truncate">{p.num_act} – {p.name}</span>
                                            <input
                                                type="checkbox"
                                                checked={isSelected}
                                                onChange={() => {}}
                                                className="w-4 h-4 accent-blue-600 rounded cursor-pointer ml-2 flex-shrink-0"
                                            />
                                        </div>
                                    );
                                })}

                                <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsProjectDropdownOpen(false);
                                        setShowNewProjectInput(true);
                                    }}
                                    className="w-full px-3 py-2 text-sm font-bold text-blue-600 dark:text-blue-400 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center gap-1.5 text-left transition-colors"
                                >
                                    <Plus size={14} /> Añadir proyecto nuevo...
                                </button>
                            </div>
                        </>
                    )}
                </div>
                <div>
                    <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Subproyecto / Área</label>
                    <select
                        className="w-full px-3 py-2.5 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm"
                        value={form.subproject}
                        onChange={e => setField("subproject", e.target.value)}
                    >
                        <option value="">— Ninguna —</option>
                        {SUBPROJECT_OPTIONS.map(o => <option key={o} value={o}>{o}</option>)}
                    </select>
                </div>
            </div>

            {/* Fila: Tipo + Estado */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                    <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Tipo</label>
                    <div className="flex gap-2">
                        <select
                            className="flex-1 min-w-0 px-3 py-2.5 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm"
                            value={form.type}
                            onChange={e => setField("type", e.target.value)}
                        >
                            {typeOptions.map(t => <option key={t} value={t}>{t}</option>)}
                        </select>
                        <button
                            type="button"
                            onClick={() => setShowNewTypeInput(prev => !prev)}
                            title="Añadir nuevo tipo"
                            className={`px-3 py-2.5 rounded-xl border-2 text-sm font-bold transition-colors flex items-center justify-center shrink-0 ${
                                showNewTypeInput
                                    ? "bg-blue-600 text-white border-blue-600"
                                    : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-blue-600 hover:border-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/30"
                            }`}
                        >
                            <Plus size={16} />
                        </button>
                    </div>
                    {showNewTypeInput && (
                        <div className="mt-2 flex gap-2">
                            <input
                                type="text"
                                autoFocus
                                placeholder="Nuevo tipo (ej: Inspección, Cotización)..."
                                className="flex-1 min-w-0 px-3 py-2 rounded-xl border-2 border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-900 outline-none text-sm focus:border-blue-500"
                                value={newTypeName}
                                onChange={e => setNewTypeName(e.target.value)}
                                onKeyDown={e => {
                                    if (e.key === "Enter") {
                                        e.preventDefault();
                                        handleAddCustomType();
                                    } else if (e.key === "Escape") {
                                        setShowNewTypeInput(false);
                                        setNewTypeName("");
                                    }
                                }}
                            />
                            <button
                                type="button"
                                onClick={() => handleAddCustomType()}
                                disabled={!newTypeName.trim()}
                                className="px-3 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-blue-700 transition-colors disabled:opacity-40 flex items-center gap-1 shrink-0"
                            >
                                <Check size={14} /> Agregar
                            </button>
                            <button
                                type="button"
                                onClick={() => { setShowNewTypeInput(false); setNewTypeName(""); }}
                                className="px-2.5 py-2 border-2 border-slate-200 dark:border-slate-700 text-slate-500 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
                                title="Cancelar"
                            >
                                <X size={14} />
                            </button>
                        </div>
                    )}
                </div>
                <div>
                    <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Estado</label>
                    <select
                        className="w-full px-3 py-2.5 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm"
                        value={form.status}
                        onChange={e => setField("status", e.target.value)}
                    >
                        {TASK_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                </div>
            </div>

            {/* Urgencia */}
            <div>
                <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-2">Urgencia</label>
                <div className="flex gap-3">
                    {[
                        { val: 1, label: "Alta", color: "bg-red-500 text-white", ring: "ring-red-500" },
                        { val: 2, label: "Media", color: "bg-amber-400 text-white", ring: "ring-amber-400" },
                        { val: 3, label: "Baja", color: "bg-sky-500 text-white", ring: "ring-sky-500" },
                    ].map(u => (
                        <button
                            key={u.val}
                            type="button"
                            onClick={() => setField("urgency", u.val)}
                            className={`flex-1 py-2.5 rounded-xl text-sm font-bold transition-all ${u.color} ${form.urgency === u.val ? `ring-2 ring-offset-2 ${u.ring} scale-105` : "opacity-40 hover:opacity-70"}`}
                        >
                            {u.val === 1 ? "🔴" : u.val === 2 ? "🟡" : "🔵"} {u.label}
                        </button>
                    ))}
                </div>
            </div>

            {/* Fecha y Hora de Vencimiento */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                    <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Fecha de Vencimiento</label>
                    <input
                        type="date"
                        className="w-full px-3 py-2.5 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm"
                        value={form.due_date}
                        onChange={e => setField("due_date", e.target.value)}
                    />
                </div>
                <div>
                    <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Hora (Opcional)</label>
                    <input
                        type="time"
                        className="w-full px-3 py-2.5 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm"
                        value={form.due_time}
                        onChange={e => setField("due_time", e.target.value)}
                    />
                </div>
            </div>

            {/* Recordatorio */}
            <div>
                <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Recordatorio</label>
                <select
                    className="w-full px-3 py-2.5 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm"
                    value={form.reminder_option}
                    onChange={e => setField("reminder_option", e.target.value)}
                >
                    {REMINDER_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                {form.reminder_option === "custom" && (
                    <input
                        type="date"
                        className="mt-2 w-full px-3 py-2.5 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm"
                        value={form.reminder_custom_date}
                        onChange={e => setField("reminder_custom_date", e.target.value)}
                    />
                )}
            </div>

            {/* Repetir Evento */}
            <div>
                <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-1 flex items-center gap-1.5">
                    <Repeat size={13} className="text-blue-600" /> Repetir Evento
                </label>
                <select
                    className="w-full px-3 py-2.5 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm"
                    value={form.recurrence_type}
                    onChange={e => setField("recurrence_type", e.target.value as RecurrenceType)}
                >
                    {RECURRENCE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>

                {form.recurrence_type === "daily" && (() => {
                    const dailyMode = form.recurrence_config?.dailyMode === "weekdays" ? "weekdays" : "all";
                    const dailyCfg: RecurrenceConfig = { ...form.recurrence_config, dailyMode };
                    const previewBase = form.due_date ? new Date(form.due_date + "T12:00:00") : new Date();
                    const previewDates = previewNextDueDates(
                        previewBase,
                        "daily",
                        1,
                        "days",
                        form.recurrence_end_date,
                        dailyCfg,
                        3
                    );
                    return (
                        <div className="mt-2 p-3 rounded-xl border-2 border-blue-100 dark:border-blue-900/40 bg-blue-50/50 dark:bg-blue-950/20 space-y-2.5">
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                Frecuencia diaria:
                            </label>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <button
                                    type="button"
                                    onClick={() => setField("recurrence_config", { ...form.recurrence_config, dailyMode: "weekdays" })}
                                    className={`px-3 py-2 rounded-lg border-2 text-left text-xs font-semibold transition-all ${
                                        dailyMode === "weekdays"
                                            ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                                            : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-400"
                                    }`}
                                >
                                    <div>Solo días de trabajo</div>
                                    <div className={`text-[10px] font-normal ${dailyMode === "weekdays" ? "text-blue-100" : "text-slate-500 dark:text-slate-400"}`}>
                                        Lunes a Viernes
                                    </div>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setField("recurrence_config", { ...form.recurrence_config, dailyMode: "all" })}
                                    className={`px-3 py-2 rounded-lg border-2 text-left text-xs font-semibold transition-all ${
                                        dailyMode === "all"
                                            ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                                            : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-400"
                                    }`}
                                >
                                    <div>Todos los días</div>
                                    <div className={`text-[10px] font-normal ${dailyMode === "all" ? "text-blue-100" : "text-slate-500 dark:text-slate-400"}`}>
                                        Los 7 días de la semana
                                    </div>
                                </button>
                            </div>
                            {previewDates.length > 0 && (
                                <p className="text-[11px] text-slate-600 dark:text-slate-300 pt-1 border-t border-blue-200/70 dark:border-blue-800/50">
                                    <span className="font-semibold">Próximas fechas: </span>
                                    {previewDates
                                        .map(d => d.toLocaleDateString("es-PR", { weekday: "short", day: "numeric", month: "short", year: "numeric" }))
                                        .join("  •  ")}
                                </p>
                            )}
                        </div>
                    );
                })()}

                {form.recurrence_type === "custom" && (() => {
                    const cfg = form.recurrence_config || { mode: "interval" };
                    const customMode: CustomRecurrenceMode = cfg.mode || "interval";
                    const updateCfg = (patch: Partial<RecurrenceConfig>) => {
                        setField("recurrence_config", { ...cfg, ...patch });
                    };
                    const handleModeChange = (newMode: CustomRecurrenceMode) => {
                        const baseDate = form.due_date ? new Date(form.due_date + "T12:00:00") : new Date();
                        if (newMode === "month_day") {
                            updateCfg({ mode: newMode, dayOfMonth: cfg.dayOfMonth ?? baseDate.getDate() });
                        } else if (newMode === "month_weekday") {
                            updateCfg({ mode: newMode, ordinal: cfg.ordinal ?? 1, weekday: cfg.weekday ?? baseDate.getDay() });
                        } else if (newMode === "month_relative_weekday") {
                            updateCfg({
                                mode: newMode,
                                weekday: cfg.weekday ?? 1,
                                ordinal: cfg.ordinal ?? 3,
                                anchorWeekday: cfg.anchorWeekday ?? 4,
                            });
                        } else if (newMode === "year_weekday") {
                            updateCfg({
                                mode: newMode,
                                ordinal: cfg.ordinal ?? 1,
                                weekday: cfg.weekday ?? baseDate.getDay(),
                                month: cfg.month ?? baseDate.getMonth(),
                            });
                        } else {
                            updateCfg({ mode: newMode });
                        }
                    };
                    const toggleWeekday = (dow: number) => {
                        const current = Array.isArray(cfg.weekdays) ? cfg.weekdays : [];
                        const next = current.includes(dow)
                            ? current.filter(d => d !== dow)
                            : [...current, dow].sort((a, b) => a - b);
                        updateCfg({ weekdays: next });
                    };

                    const previewBase = form.due_date ? new Date(form.due_date + "T12:00:00") : new Date();
                    const previewDates = previewNextDueDates(
                        previewBase,
                        form.recurrence_type,
                        form.recurrence_interval,
                        form.recurrence_unit,
                        form.recurrence_end_date,
                        cfg,
                        3
                    );
                    const ruleSummary = formatRecurrenceLabel({
                        recurrence_type: form.recurrence_type,
                        recurrence_interval: form.recurrence_interval,
                        recurrence_unit: form.recurrence_unit,
                        recurrence_config: cfg,
                    });

                    return (
                        <div className="mt-2 p-3 rounded-xl border-2 border-blue-100 dark:border-blue-900/40 bg-blue-50/50 dark:bg-blue-950/20 space-y-3">
                            <div>
                                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                    Tipo de regla personalizada:
                                </label>
                                <select
                                    className="w-full px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm font-medium"
                                    value={customMode}
                                    onChange={e => handleModeChange(e.target.value as CustomRecurrenceMode)}
                                >
                                    {CUSTOM_RECURRENCE_MODES.map(m => (
                                        <option key={m.value} value={m.value}>{m.label}</option>
                                    ))}
                                </select>
                                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                                    {CUSTOM_RECURRENCE_MODES.find(m => m.value === customMode)?.hint}
                                </p>
                            </div>

                            {customMode === "interval" && (
                                <div className="space-y-2">
                                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                        Repetir cada:
                                    </label>
                                    <div className="grid grid-cols-2 gap-2">
                                        <input
                                            type="number"
                                            min={1}
                                            max={365}
                                            className="w-full px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm font-semibold"
                                            value={form.recurrence_interval}
                                            onChange={e => setField("recurrence_interval", Math.max(1, parseInt(e.target.value) || 1))}
                                        />
                                        <select
                                            className="w-full px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm"
                                            value={form.recurrence_unit}
                                            onChange={e => setField("recurrence_unit", e.target.value as RecurrenceUnit)}
                                        >
                                            {RECURRENCE_UNITS.map(u => <option key={u.value} value={u.value}>{u.label}</option>)}
                                        </select>
                                    </div>
                                    {form.recurrence_unit === "weeks" && (
                                        <div className="pt-1">
                                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                                                Días de la semana (opcional):
                                            </label>
                                            <div className="flex flex-wrap gap-1.5">
                                                {WEEKDAY_OPTIONS.map(w => {
                                                    const selected = Array.isArray(cfg.weekdays) && cfg.weekdays.includes(w.value);
                                                    return (
                                                        <button
                                                            key={w.value}
                                                            type="button"
                                                            onClick={() => toggleWeekday(w.value)}
                                                            className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                                                                selected
                                                                    ? "bg-blue-600 text-white border-blue-600"
                                                                    : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400"
                                                            }`}
                                                        >
                                                            {w.short}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            {customMode === "month_day" && (
                                <div className="grid grid-cols-2 gap-2">
                                    <div>
                                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                            Día del mes:
                                        </label>
                                        <select
                                            className="w-full px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm font-medium"
                                            value={cfg.dayOfMonth ?? 15}
                                            onChange={e => updateCfg({ dayOfMonth: parseInt(e.target.value, 10) })}
                                        >
                                            {Array.from({ length: 31 }, (_, i) => i + 1).map(d => (
                                                <option key={d} value={d}>Día {d}</option>
                                            ))}
                                            <option value={-1}>Último día del mes</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                            Cada cuántos meses:
                                        </label>
                                        <input
                                            type="number"
                                            min={1}
                                            max={36}
                                            className="w-full px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm font-semibold"
                                            value={form.recurrence_interval}
                                            onChange={e => setField("recurrence_interval", Math.max(1, parseInt(e.target.value) || 1))}
                                        />
                                    </div>
                                </div>
                            )}

                            {customMode === "month_weekday" && (
                                <div className="grid grid-cols-3 gap-2">
                                    <div>
                                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                            Orden:
                                        </label>
                                        <select
                                            className="w-full px-2.5 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm"
                                            value={cfg.ordinal ?? 1}
                                            onChange={e => updateCfg({ ordinal: parseInt(e.target.value, 10) })}
                                        >
                                            {ORDINAL_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                            Día:
                                        </label>
                                        <select
                                            className="w-full px-2.5 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm"
                                            value={cfg.weekday ?? 2}
                                            onChange={e => updateCfg({ weekday: parseInt(e.target.value, 10) })}
                                        >
                                            {WEEKDAY_OPTIONS.map(w => <option key={w.value} value={w.value}>{w.label}</option>)}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                            Cada N meses:
                                        </label>
                                        <input
                                            type="number"
                                            min={1}
                                            max={36}
                                            className="w-full px-2.5 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm font-semibold"
                                            value={form.recurrence_interval}
                                            onChange={e => setField("recurrence_interval", Math.max(1, parseInt(e.target.value) || 1))}
                                        />
                                    </div>
                                </div>
                            )}

                            {customMode === "month_relative_weekday" && (
                                <div className="space-y-2">
                                    <div className="grid grid-cols-2 gap-2">
                                        <div>
                                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                Día que se repite:
                                            </label>
                                            <select
                                                className="w-full px-2.5 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm"
                                                value={cfg.weekday ?? 1}
                                                onChange={e => updateCfg({ weekday: parseInt(e.target.value, 10) })}
                                            >
                                                {WEEKDAY_OPTIONS.map(w => <option key={w.value} value={w.value}>{w.label}</option>)}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                                Cada cuántos meses:
                                            </label>
                                            <input
                                                type="number"
                                                min={1}
                                                max={36}
                                                className="w-full px-2.5 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm font-semibold"
                                                value={form.recurrence_interval}
                                                onChange={e => setField("recurrence_interval", Math.max(1, parseInt(e.target.value) || 1))}
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                            De la semana que contiene al:
                                        </label>
                                        <div className="grid grid-cols-2 gap-2">
                                            <select
                                                className="w-full px-2.5 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm"
                                                value={cfg.ordinal ?? 3}
                                                onChange={e => updateCfg({ ordinal: parseInt(e.target.value, 10) })}
                                            >
                                                {ORDINAL_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                                            </select>
                                            <select
                                                className="w-full px-2.5 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm"
                                                value={cfg.anchorWeekday ?? 4}
                                                onChange={e => updateCfg({ anchorWeekday: parseInt(e.target.value, 10) })}
                                            >
                                                {WEEKDAY_OPTIONS.map(w => <option key={w.value} value={w.value}>{w.label}</option>)}
                                            </select>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {customMode === "year_weekday" && (
                                <div className="grid grid-cols-2 gap-2">
                                    <div>
                                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                            Orden:
                                        </label>
                                        <select
                                            className="w-full px-2.5 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm"
                                            value={cfg.ordinal ?? 1}
                                            onChange={e => updateCfg({ ordinal: parseInt(e.target.value, 10) })}
                                        >
                                            {ORDINAL_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                            Día de la semana:
                                        </label>
                                        <select
                                            className="w-full px-2.5 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm"
                                            value={cfg.weekday ?? 1}
                                            onChange={e => updateCfg({ weekday: parseInt(e.target.value, 10) })}
                                        >
                                            {WEEKDAY_OPTIONS.map(w => <option key={w.value} value={w.value}>{w.label}</option>)}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                            Mes:
                                        </label>
                                        <select
                                            className="w-full px-2.5 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm"
                                            value={cfg.month ?? 0}
                                            onChange={e => updateCfg({ month: parseInt(e.target.value, 10) })}
                                        >
                                            {MONTH_OPTIONS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                            Cada N años:
                                        </label>
                                        <input
                                            type="number"
                                            min={1}
                                            max={20}
                                            className="w-full px-2.5 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm font-semibold"
                                            value={form.recurrence_interval}
                                            onChange={e => setField("recurrence_interval", Math.max(1, parseInt(e.target.value) || 1))}
                                        />
                                    </div>
                                </div>
                            )}

                            {/* Resumen y vista previa de próximas fechas */}
                            <div className="pt-2 border-t border-blue-200/70 dark:border-blue-800/50 space-y-1">
                                {ruleSummary && (
                                    <p className="text-xs font-bold text-blue-700 dark:text-blue-300">
                                        Regla: {ruleSummary}
                                    </p>
                                )}
                                {previewDates.length > 0 ? (
                                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                        <span className="font-semibold">Próximas fechas: </span>
                                        {previewDates
                                            .map(d => d.toLocaleDateString("es-PR", { weekday: "short", day: "numeric", month: "short", year: "numeric" }))
                                            .join("  •  ")}
                                    </p>
                                ) : (
                                    <p className="text-[11px] text-amber-600 dark:text-amber-400">
                                        No hay fechas futuras dentro del límite configurado.
                                    </p>
                                )}
                            </div>
                        </div>
                    );
                })()}

                {form.recurrence_type !== "none" && (
                    <div className="mt-2 space-y-1.5">
                        <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            Repetir hasta (Opcional — dejar vacío para repetir siempre):
                        </label>
                        <input
                            type="date"
                            className="w-full px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-blue-500 outline-none text-sm"
                            value={form.recurrence_end_date}
                            onChange={e => setField("recurrence_end_date", e.target.value)}
                        />
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Al marcar este pendiente como Completado, se creará automáticamente la siguiente repetición.
                        </p>
                    </div>
                )}
            </div>

            {/* Responsables */}
            <div>
                <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">
                    Responsables
                </label>
                
                {/* Desplegable de usuarios registrados */}
                <div className="mb-3">
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        Seleccionar usuario registrado (con acceso al proyecto o sistema):
                    </label>
                    <select
                        className="w-full px-3 py-2.5 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none text-sm focus:border-blue-500"
                        onChange={(e) => {
                            const val = e.target.value;
                            if (!val) return;
                            const u = projectUsers.find(x => x.email === val);
                            if (u) {
                                addAssigneeObj(u.name, u.email);
                            }
                            e.target.value = "";
                        }}
                    >
                        <option value="">
                            {projectUsers.length > 0 
                                ? (form.project_id ? "-- Seleccionar usuario del proyecto --" : "-- Seleccionar usuario registrado --")
                                : "-- No hay usuarios registrados o cargando... --"}
                        </option>
                        {projectUsers.map((u, idx) => (
                            <option key={idx} value={u.email}>
                                👤 {u.name} ({u.email})
                            </option>
                        ))}
                    </select>
                </div>

                {/* Campos para ingresar responsable manualmente (Nombre e Email) */}
                <div className="space-y-2 mb-2">
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                        O agregar responsable (Registrado o Externo):
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                            type="text"
                            placeholder="Nombre del responsable..."
                            className="px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none text-sm focus:border-blue-500"
                            value={newAssigneeName}
                            onChange={e => setNewAssigneeName(e.target.value)}
                        />
                        <input
                            type="email"
                            placeholder="Email (para enviarle notificación)..."
                            className="px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none text-sm focus:border-blue-500"
                            value={newAssigneeEmail}
                            onChange={e => setNewAssigneeEmail(e.target.value)}
                            onKeyDown={e => e.key === "Enter" && (e.preventDefault(), handleAddManualAssignee())}
                        />
                    </div>
                    <button
                        type="button"
                        onClick={handleAddManualAssignee}
                        className="px-4 py-2 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700 transition-colors flex items-center justify-center gap-1.5"
                    >
                        <Plus size={16} /> Agregar Responsable
                    </button>
                </div>

                {/* Lista de asignados seleccionados */}
                {form.assignees.length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-3">
                        {form.assignees.map((aStr, idx) => {
                            const parsed = parseAssignee(aStr);
                            return (
                                <span key={idx} className="flex items-center gap-1.5 bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-200 text-xs font-semibold px-3 py-1.5 rounded-full border border-blue-200 dark:border-blue-800">
                                    <span>👤 {parsed.name}</span>
                                    {parsed.email && <span className="text-[10px] opacity-75">&lt;{parsed.email}&gt;</span>}
                                    <button type="button" onClick={() => removeAssignee(aStr)} className="ml-1 text-slate-400 hover:text-red-500 transition-colors">
                                        <X size={12} />
                                    </button>
                                </span>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Etiquetas */}
            <div>
                <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Etiquetas</label>
                <div className="flex flex-wrap gap-2 mb-2">
                    {COMMON_TAGS.map(tag => (
                        <button
                            key={tag}
                            type="button"
                            onClick={() => form.tags.includes(tag) ? removeTag(tag) : addTag(tag)}
                            className={`text-[11px] px-2.5 py-1 rounded-full border font-semibold transition-colors ${form.tags.includes(tag) ? "bg-blue-600 text-white border-blue-600" : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400"}`}
                        >
                            {tag}
                        </button>
                    ))}
                </div>
                <div className="flex gap-2">
                    <input
                        type="text"
                        placeholder="Etiqueta personalizada..."
                        className="flex-1 px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none text-sm focus:border-blue-500"
                        value={newTag}
                        onChange={e => setNewTag(e.target.value)}
                        onKeyDown={e => e.key === "Enter" && (e.preventDefault(), addTag(newTag))}
                    />
                    <button type="button" onClick={() => addTag(newTag)} className="px-4 py-2 bg-slate-600 text-white rounded-xl text-sm font-bold hover:bg-slate-700 transition-colors">
                        <Plus size={16} />
                    </button>
                </div>
                {form.tags.filter(t => !COMMON_TAGS.includes(t)).length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-2">
                        {form.tags.filter(t => !COMMON_TAGS.includes(t)).map(tag => (
                            <span key={tag} className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold px-3 py-1.5 rounded-full border border-slate-300 dark:border-slate-600">
                                #{tag}
                                <button type="button" onClick={() => removeTag(tag)} className="ml-1 hover:text-red-500"><X size={12} /></button>
                            </span>
                        ))}
                    </div>
                )}
            </div>

            {/* Enlaces */}
            <div>
                <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">
                    <Link2 size={12} className="inline mr-1" />
                    Enlaces Relacionados
                </label>
                <div className="space-y-2 mb-2">
                    <input
                        type="text"
                        placeholder="Etiqueta (ej: SharePoint del Proyecto)"
                        className="w-full px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none text-sm focus:border-blue-500"
                        value={newLink.label}
                        onChange={e => setNewLink(prev => ({ ...prev, label: e.target.value }))}
                    />
                    <div className="flex gap-2">
                        <input
                            type="url"
                            placeholder="https://..."
                            className="flex-1 px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none text-sm focus:border-blue-500"
                            value={newLink.url}
                            onChange={e => setNewLink(prev => ({ ...prev, url: e.target.value }))}
                        />
                        <button type="button" onClick={addLink} className="px-4 py-2 bg-slate-600 text-white rounded-xl text-sm font-bold hover:bg-slate-700 transition-colors flex items-center gap-1">
                            <Plus size={16} />
                        </button>
                    </div>
                </div>
                {form.links.map((l, i) => (
                    <div key={i} className="flex items-center gap-2 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-xl px-3 py-2 mb-1">
                        <Link2 size={14} className="text-blue-500 shrink-0" />
                        <a href={l.url} target="_blank" rel="noreferrer" className="text-sm text-blue-600 hover:underline truncate flex-1">{l.label || l.url}</a>
                        <button type="button" onClick={() => removeLink(i)} className="text-slate-400 hover:text-red-500"><Trash2 size={14} /></button>
                    </div>
                ))}
            </div>

            {/* Adjuntos: Dibujos, Emails y Archivos (disponible al crear y editar) */}
            <div
                onDragOver={e => { e.preventDefault(); setIsDraggingFiles(true); }}
                onDragLeave={e => { e.preventDefault(); setIsDraggingFiles(false); }}
                onDrop={handleDropFiles}
                onPaste={handlePasteIntoAttachments}
                className={`rounded-2xl border-2 p-4 transition-colors ${
                    isDraggingFiles
                        ? "border-blue-500 bg-blue-50/70 dark:bg-blue-950/30 border-dashed"
                        : "border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50"
                }`}
            >
                <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                    <label className="text-xs font-bold uppercase tracking-widest text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                        <Paperclip size={13} />
                        Adjuntos (Dibujos, Emails y Archivos)
                    </label>
                    <span className="text-[11px] text-slate-400">
                        {(attachments.length + pendingAttachments.length)} adjunto{(attachments.length + pendingAttachments.length) !== 1 ? "s" : ""}
                    </span>
                </div>

                {/* Botones rápidos por tipo */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
                    <label className="cursor-pointer flex flex-col items-center justify-center gap-1 px-3 py-2.5 rounded-xl border-2 border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/50 transition-colors text-xs font-bold text-center">
                        <ImageIcon size={16} />
                        <span>Subir Dibujo</span>
                        <input
                            type="file"
                            multiple
                            className="hidden"
                            accept={DRAWING_ACCEPT}
                            onChange={e => handleFileUpload(e, "drawing")}
                        />
                    </label>

                    <button
                        type="button"
                        onClick={() => setIsDrawingModalOpen(true)}
                        className="flex flex-col items-center justify-center gap-1 px-3 py-2.5 rounded-xl border-2 border-teal-200 dark:border-teal-800/70 bg-teal-50/70 dark:bg-teal-950/20 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-950/50 transition-colors text-xs font-bold text-center"
                    >
                        <PenTool size={16} />
                        <span>Hacer Dibujo</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setIsEmailModalOpen(true)}
                        className="flex flex-col items-center justify-center gap-1 px-3 py-2.5 rounded-xl border-2 border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/20 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-950/50 transition-colors text-xs font-bold text-center"
                    >
                        <Mail size={16} />
                        <span>Adjuntar Email</span>
                    </button>

                    <label className="cursor-pointer flex flex-col items-center justify-center gap-1 px-3 py-2.5 rounded-xl border-2 border-blue-200 dark:border-blue-800/70 bg-blue-50/70 dark:bg-blue-950/20 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/50 transition-colors text-xs font-bold text-center">
                        <Upload size={16} />
                        <span>Subir Archivo</span>
                        <input
                            type="file"
                            multiple
                            className="hidden"
                            accept={ALL_FILES_ACCEPT}
                            onChange={e => handleFileUpload(e)}
                        />
                    </label>
                </div>

                {/* Zona informativa de arrastrar y soltar */}
                <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                    {uploadingFile ? (
                        <>
                            <Loader2 size={14} className="animate-spin text-blue-500" />
                            <span>Subiendo adjunto...</span>
                        </>
                    ) : (
                        <span>
                            {isDraggingFiles
                                ? "Suelta los archivos aquí para adjuntarlos..."
                                : "Arrastra dibujos, planos, correos (.eml/.msg) o archivos aquí, o pega una captura con Ctrl+V (máx. 25 MB c/u)."}
                        </span>
                    )}
                </div>

                {!reminderId && pendingAttachments.length > 0 && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-2 font-semibold">
                        Estos adjuntos se subirán automáticamente cuando guardes el pendiente.
                    </p>
                )}

                {/* Cola de adjuntos pendientes (antes de guardar un pendiente nuevo) */}
                {pendingAttachments.length > 0 && (
                    <div className="space-y-2 mt-3">
                        {pendingAttachments.map(item => {
                            const badgeClass = item.attachmentType === "drawing"
                                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                                : item.attachmentType === "email"
                                    ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300"
                                    : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300";
                            const badgeText = item.attachmentType === "drawing" ? "Dibujo" : item.attachmentType === "email" ? "Email" : "Archivo";
                            return (
                                <div key={item.tempId} className="flex items-center gap-2.5 bg-white dark:bg-slate-900 rounded-xl px-3 py-2 border border-amber-200 dark:border-amber-800/60">
                                    {item.previewUrl ? (
                                        <img src={item.previewUrl} alt={item.file.name} className="w-10 h-10 object-cover rounded-lg border border-slate-200 dark:border-slate-700 shrink-0" />
                                    ) : item.attachmentType === "email" ? (
                                        <div className="w-10 h-10 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 flex items-center justify-center text-indigo-500 shrink-0">
                                            <Mail size={18} />
                                        </div>
                                    ) : (
                                        <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 shrink-0">
                                            <FileText size={18} />
                                        </div>
                                    )}
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">{item.file.name}</span>
                                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${badgeClass}`}>{badgeText}</span>
                                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">Por subir</span>
                                        </div>
                                        <p className="text-[10px] text-slate-400">
                                            {formatFileSize(item.file.size)}
                                            {item.emailMeta?.subject ? ` • Asunto: ${item.emailMeta.subject}` : ""}
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => handleRemovePendingAttachment(item.tempId)}
                                        className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                                        title="Quitar"
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* Adjuntos ya guardados */}
                {attachments.length > 0 && (
                    <div className="space-y-2 mt-3">
                        {attachments.map(att => {
                            const isImg = isPreviewableImage(att.file_name, att.mime_type);
                            const badgeClass = att.attachment_type === "drawing"
                                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                                : att.attachment_type === "email"
                                    ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300"
                                    : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300";
                            const badgeText = att.attachment_type === "drawing" ? "Dibujo" : att.attachment_type === "email" ? "Email" : "Archivo";
                            return (
                                <div key={att.id} className="flex items-center gap-2.5 bg-white dark:bg-slate-900 rounded-xl px-3 py-2 border border-slate-200 dark:border-slate-700">
                                    {isImg ? (
                                        <button
                                            type="button"
                                            onClick={() => setPreviewAttachment(att)}
                                            className="w-10 h-10 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0 hover:opacity-80 transition-opacity"
                                            title="Ver dibujo"
                                        >
                                            <img src={att.file_url} alt={att.file_name} className="w-full h-full object-cover" />
                                        </button>
                                    ) : att.attachment_type === "email" ? (
                                        <button
                                            type="button"
                                            onClick={() => setPreviewAttachment(att)}
                                            className="w-10 h-10 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 flex items-center justify-center text-indigo-500 shrink-0 hover:bg-indigo-100 transition-colors"
                                            title="Ver email"
                                        >
                                            <Mail size={18} />
                                        </button>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => setPreviewAttachment(att)}
                                            className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 shrink-0 hover:bg-slate-200 transition-colors"
                                            title="Ver archivo"
                                        >
                                            <FileText size={18} />
                                        </button>
                                    )}
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <button
                                                type="button"
                                                onClick={() => setPreviewAttachment(att)}
                                                className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline truncate text-left"
                                            >
                                                {att.file_name}
                                            </button>
                                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${badgeClass}`}>{badgeText}</span>
                                        </div>
                                        <p className="text-[10px] text-slate-400 truncate">
                                            {new Date(att.created_at).toLocaleDateString()}
                                            {att.file_size ? ` • ${formatFileSize(att.file_size)}` : ""}
                                            {att.email_meta?.from ? ` • De: ${att.email_meta.from}` : ""}
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => setPreviewAttachment(att)}
                                            className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition-colors"
                                            title="Vista previa"
                                        >
                                            <Eye size={14} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => downloadAttachment(att.file_url, att.file_name)}
                                            className="p-1.5 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg transition-colors"
                                            title="Descargar"
                                        >
                                            <Download size={14} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDeleteSavedAttachment(att)}
                                            className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                                            title="Eliminar adjunto"
                                        >
                                            <Trash2 size={14} />
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Modales de dibujo, email y vista previa */}
            <DrawingCanvasModal
                isOpen={isDrawingModalOpen}
                onClose={() => setIsDrawingModalOpen(false)}
                onAttach={file => processAddedFiles([file], "drawing")}
            />
            <EmailAttachModal
                isOpen={isEmailModalOpen}
                onClose={() => setIsEmailModalOpen(false)}
                onAttachEmailFile={(file, meta) => processAddedFiles([file], "email", meta)}
            />
            <AttachmentPreviewModal
                attachment={previewAttachment}
                onClose={() => setPreviewAttachment(null)}
            />

            {/* Comentarios y Seguimiento (solo si hay reminderId) */}
            {reminderId && (
                <div>
                    <label className="block text-xs font-bold uppercase tracking-widest text-slate-500 mb-2">Seguimiento y Comentarios</label>
                    <div className="space-y-3 mb-3">
                        {comments.map(c => (
                            <div key={c.id} className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-3">
                                <div className="flex items-center justify-between mb-1">
                                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">👤 {c.user_name}</span>
                                    <span className="text-[10px] text-slate-400">{new Date(c.created_at).toLocaleString()}</span>
                                </div>
                                <p className="text-sm text-slate-700 dark:text-slate-300">{c.comment}</p>
                            </div>
                        ))}
                    </div>
                    <div className="flex gap-2">
                        <textarea
                            rows={2}
                            placeholder="Agregar nota de seguimiento..."
                            className="flex-1 px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none text-sm focus:border-blue-500 resize-none"
                            value={newComment}
                            onChange={e => setNewComment(e.target.value)}
                        />
                        <button type="button" onClick={handleAddComment} className="px-4 py-2 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 transition-colors text-sm">
                            Agregar
                        </button>
                    </div>
                </div>
            )}

            {/* Botones de acción */}
            <div className="fixed bottom-0 right-0 w-full max-w-4xl bg-white dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 p-4 flex gap-3 z-10">
                <button type="button" onClick={onCancel} className="flex-1 py-3 rounded-xl border-2 border-slate-300 dark:border-slate-700 text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900 transition-colors">
                    Cancelar
                </button>
                <button type="button" onClick={handleSave} disabled={saving} className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold transition-colors disabled:opacity-60">
                    {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                    {saving ? "Guardando..." : (reminderId ? "Actualizar Pendiente" : "Guardar Pendiente")}
                </button>
            </div>
        </div>
    );
}
