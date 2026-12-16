"use client";

import { useState, useEffect, useRef, forwardRef, useImperativeHandle, Fragment } from "react";
import { supabase } from "@/lib/supabase";
import { Save, ShieldCheck, Plus, Trash2, Download, Upload, Printer, FileText, X, ListChecks } from "lucide-react";
import FloatingFormActions from "./FloatingFormActions";
import { formatDate, getLocalStorageItem } from "@/lib/utils";
import type { FormRef } from "./ProjectForm";
import SubcontractItemsModal from "./SubcontractItemsModal";
import PaymentPlansModal from "./PaymentPlansModal";

const COMPLIANCE_DOCS = [
    "Póliza del Fondo del Seguro del Estado",
    "Póliza de Responsabilidad Pública",
    "Resolución Corporativa",
    "Nómina Certificada",
    "Acuerdo de Reducción Período Tomar Alimentos",
    "Carteles en la Oficina",
    "Permiso Único Incidental",
    "Registro Único de Licitadores",
    "Intervencion de Cumplimiento Laboral",
    "CERTIFICATION OF DBE PARTICIPATION",
    "Subcontratos",
    "Otros",
];

const COMPLIANCE_STATUSES = ["Aprobado", "Deficiente", "No requerido"];

type ComplianceFile = {
    url: string;
    name: string;
    uploaded_at?: string;
};

type ComplianceRecord = {
    id?: string;
    project_id?: string;
    doc_type: string;
    date_received: string;
    date_expiry: string;
    date_validated: string;
    status: string;
    subcontractor_name?: string;
    subcontract_number?: string; // Número del subcontrato ingresado manualmente
    is_sub_doc?: boolean; // New flag for hierarchical logic
    is_subcontractor?: boolean; // Indicar si es subcontratista principal
    is_general?: boolean;
    custom_doc_name?: string;
    email_sent_14d?: boolean;
    file_url?: string;
    file_name?: string;
    files?: ComplianceFile[];
    assigned_items?: any[];
    payment_plan_dates?: string[];
};

function getRecordFiles(r: ComplianceRecord): ComplianceFile[] {
    if (Array.isArray(r.files) && r.files.length > 0) {
        return r.files.filter((f): f is ComplianceFile => Boolean(f && f.url));
    }
    if (r.file_url) {
        return [{ url: r.file_url, name: r.file_name || "Documento" }];
    }
    return [];
}

function isExpired(date_expiry: string, date_substantial_completion?: string | null): boolean {
    if (!date_expiry || date_expiry === "N/A" || date_expiry.toUpperCase() === "N/A") return false;
    
    // Regla A y B
    const referenceDate = date_substantial_completion ? new Date(date_substantial_completion + "T00:00:00") : new Date();
    if (!date_substantial_completion) {
        referenceDate.setHours(0, 0, 0, 0);
    }
    
    const expiry = new Date(date_expiry + "T00:00:00");
    if (isNaN(expiry.getTime())) return false;
    
    return expiry < referenceDate;
}

type ComplianceFocusTarget = {
    docId?: string;
    docType?: string;
    subcontractorName?: string;
    customDocName?: string;
    nonce: number;
};

const ComplianceForm = forwardRef<FormRef, { projectId?: string, numAct?: string, onDirty?: () => void, onSaved?: () => void, focusTarget?: ComplianceFocusTarget | null }>(function ComplianceForm({ projectId, numAct, onDirty, onSaved, focusTarget }, ref) {
    const [records, setRecords] = useState<ComplianceRecord[]>([]);
    const [loading, setLoading] = useState(false);
    const [expandedRows, setExpandedRows] = useState<Record<number, boolean>>({});
    const lastRowRef = useRef<HTMLTableRowElement | null>(null);
    const rowRefs = useRef<Record<number, HTMLTableRowElement | null>>({});
    const lastFocusNonceRef = useRef<number | null>(null);
    const [highlightedIdx, setHighlightedIdx] = useState<number | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [uploadTargetIdx, setUploadTargetIdx] = useState<number | null>(null);
    const [activeSubcontractModal, setActiveSubcontractModal] = useState<number | null>(null);
    const [activePaymentPlanModal, setActivePaymentPlanModal] = useState<number | null>(null);
    const [dateSubstantialCompletion, setDateSubstantialCompletion] = useState<string | null>(null);

    const checkUpcomingExpiries = async (docs: any[]) => {
        const registrationStr = getLocalStorageItem("pact_registration");
        if (!registrationStr) return;
        let user = null;
        try {
            user = JSON.parse(registrationStr);
        } catch (e) {
            console.error("Error parsing registration", e);
        }
        if (!user || !user.email) return;

        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const sevenDaysFromNow = new Date(today);
        sevenDaysFromNow.setDate(sevenDaysFromNow.getDate() + 7);

        for (const doc of docs) {
            if (doc.email_sent_14d) continue;

            let isExpiringSoon = false;
            let expiringDateStr = "";
            let reason = "vencimiento"; // "vencimiento" o "plan de pago"

            if (doc.date_expiry && doc.date_expiry !== "N/A") {
                const expiry = new Date(doc.date_expiry + "T00:00:00");
                if (expiry >= today && expiry <= sevenDaysFromNow) {
                    isExpiringSoon = true;
                    expiringDateStr = doc.date_expiry;
                }
            }

            if (!isExpiringSoon && doc.doc_type === "Póliza del Fondo del Seguro del Estado" && doc.payment_plan_dates && doc.payment_plan_dates.length > 0) {
                for (const planDate of doc.payment_plan_dates) {
                    const planExpiry = new Date(planDate + "T00:00:00");
                    if (planExpiry >= today && planExpiry <= sevenDaysFromNow) {
                        isExpiringSoon = true;
                        expiringDateStr = planDate;
                        reason = "plan de pago";
                        break;
                    }
                }
            }

            if (isExpiringSoon) {
                const docNameDetail = doc.doc_type === "Otros" ? doc.custom_doc_name : doc.doc_type;
                const docName = doc.subcontractor_name ? `${docNameDetail} (${doc.subcontractor_name})` : docNameDetail;
                const dateFormatted = formatDate(expiringDateStr);

                try {
                    const emailData = {
                        to: user.email,
                        subject: `🚨 AVISO DE VENCIMIENTO (7 DÍAS): ${docName}`,
                        text: `Hola ${user.name},\n\nEste es un recordatorio automático del Programa ACT.\n\nEl documento de cumplimiento laboral "${docName}" tiene una fecha de ${reason} que vencerá en 1 semana o menos (Fecha: ${dateFormatted}).\n\nPor favor, actualice el documento en el sistema lo antes posible para evitar penalidades o retrasos.\n\nSaludos,\nSistema PACT`,
                        html: `
                            <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
                                <div style="background-color: #ef4444; padding: 20px; text-align: center;">
                                    <h2 style="color: white; margin: 0;">🚨 Aviso de Vencimiento de Cumplimiento Laboral</h2>
                                </div>
                                <div style="padding: 30px;">
                                    <p>Hola <strong>${user.name}</strong>,</p>
                                    <p>Este es un recordatorio automático de su sistema de Programa ACT.</p>
                                    <p>El siguiente documento tiene una fecha de <strong>${reason}</strong> que vencerá pronto y requiere su atención inmediata:</p>
                                    <div style="background-color: #f8fafc; padding: 15px; border-left: 4px solid #ef4444; margin: 20px 0;">
                                        <p style="margin: 0 0 5px 0;"><strong>Documento / Contratista:</strong> ${docName}</p>
                                        <p style="margin: 0; color: #dc2626;"><strong>Fecha de ${reason}:</strong> ${dateFormatted}</p>
                                    </div>
                                    <p>Por favor, adquiera o solicite el documento actualizado para mantener su cumplimiento activo.</p>
                                </div>
                            </div>
                        `,
                    };

                    // @ts-ignore
                    const api = typeof window !== "undefined" ? (window as any).electronAPI : null;
                    let response;

                    if (api?.sendEmail) {
                        response = await api.sendEmail(emailData);
                    } else {
                        // Fallback para versión Web
                        const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/send-email`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(emailData)
                        });
                        response = await res.json();
                    }

                    if (response && (response.success || response.messageId)) {
                        // Marcar en DB que ya se envió el email de 14 días
                        const { error } = await supabase
                            .from("labor_compliance")
                            .update({ email_sent_14d: true })
                            .eq("id", doc.id);

                        if (!error) {
                            console.log(`Email de vencimiento (14 días) enviado a ${user.email} para el documento ${doc.doc_type}`);
                        }
                    }
                } catch (err) {
                    console.error("Fallo al enviar correo de aviso:", err);
                }
            }
        }
    };

    const fetchCompliance = async () => {
        // Fetch project date_substantial_completion
        if (projectId) {
            const { data: projectData } = await supabase.from("projects").select("date_substantial_completion").eq("id", projectId).single();
            if (projectData?.date_substantial_completion) {
                setDateSubstantialCompletion(projectData.date_substantial_completion);
            }
        }

        const { data } = await supabase.from("labor_compliance").select("*").eq("project_id", projectId);
        if (data && data.length > 0) {
            setRecords(data.map(r => ({
                ...r,
                email_sent_14d: r.email_sent_14d || false,
                subcontract_number: r.subcontract_number || "",
                is_general: r.is_general || false,
                files: getRecordFiles(r),
            }))
            .sort((a, b) => {
                const subA = (a.subcontractor_name || "").toLowerCase();
                const subB = (b.subcontractor_name || "").toLowerCase();
                if (subA !== subB) return subA.localeCompare(subB);

                // Agrupar cada encabezado inmediatamente con sus subfilas sin intercalar filas sueltas
                const getRank = (rec: any) => {
                    if (!rec.is_sub_doc && !rec.is_subcontractor && !rec.is_general && rec.doc_type !== "Subcontratos") return 0;
                    if (rec.is_general && !rec.is_subcontractor && !rec.is_sub_doc) return 1;
                    if (rec.is_general && !rec.is_subcontractor && rec.is_sub_doc) return 2;
                    if (!rec.is_sub_doc) return 3;
                    return 4;
                };
                const rankA = getRank(a);
                const rankB = getRank(b);
                if (rankA !== rankB) return rankA - rankB;

                return (a.doc_type || "").localeCompare(b.doc_type || "");
            }));
            setTimeout(() => checkUpcomingExpiries(data), 2000); // Check shortly after loading
        } else {
            addRecord([], true);
        }
    };

    useEffect(() => {
        if (projectId) {
            fetchCompliance();

            // Sincronización en tiempo real
            const channel = supabase
                .channel(`compliance-form-${projectId}`)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'labor_compliance', filter: `project_id=eq.${projectId}` }, () => fetchCompliance())
                .subscribe();

            return () => {
                supabase.removeChannel(channel);
            };
        }
    }, [projectId]);

    useEffect(() => {
        if (!focusTarget || records.length === 0) return;
        if (lastFocusNonceRef.current === focusTarget.nonce) return;

        let targetIdx = -1;
        if (focusTarget.docId) {
            targetIdx = records.findIndex(r => r.id === focusTarget.docId);
        }
        if (targetIdx === -1 && focusTarget.docType) {
            targetIdx = records.findIndex(r => {
                const sameType = (r.doc_type || "") === (focusTarget.docType || "");
                const sameSub = (r.subcontractor_name || "") === (focusTarget.subcontractorName || "");
                const sameCustom = focusTarget.docType === "Otros"
                    ? (r.custom_doc_name || "") === (focusTarget.customDocName || "")
                    : true;
                return sameType && sameSub && sameCustom;
            });
        }

        if (targetIdx === -1) return;
        lastFocusNonceRef.current = focusTarget.nonce;

        if (records[targetIdx].is_sub_doc) {
            for (let p = targetIdx - 1; p >= 0; p--) {
                if (!records[p].is_sub_doc) {
                    setExpandedRows(prev => ({ ...prev, [p]: true }));
                    break;
                }
            }
        }

        setHighlightedIdx(targetIdx);
        const scrollTimer = setTimeout(() => {
            const rowEl = rowRefs.current[targetIdx];
            if (rowEl) {
                rowEl.scrollIntoView({ behavior: "smooth", block: "center" });
            }
        }, 150);

        const clearTimer = setTimeout(() => {
            setHighlightedIdx(prev => (prev === targetIdx ? null : prev));
        }, 4000);

        return () => {
            clearTimeout(scrollTimer);
            clearTimeout(clearTimer);
        };
    }, [focusTarget, records]);

    const buildNewRecord = (
        docType?: string,
        subName?: string,
        isSub?: boolean,
        isSubcontractor?: boolean,
        subNumber?: string,
        isGeneral?: boolean
    ): ComplianceRecord => ({
        project_id: projectId,
        doc_type: docType || COMPLIANCE_DOCS[0],
        date_received: "",
        date_expiry: "",
        date_validated: "",
        status: COMPLIANCE_STATUSES[0],
        subcontractor_name: subName || "",
        subcontract_number: subNumber || "",
        is_sub_doc: isSub || false,
        is_subcontractor: isSubcontractor || false,
        is_general: isGeneral || false,
        custom_doc_name: "",
        email_sent_14d: false,
        file_url: "",
        file_name: "",
        files: [],
        payment_plan_dates: [],
    });

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        const targetIdx = uploadTargetIdx;
        if (!file || targetIdx === null || !projectId) return;
        
        setLoading(true);
        try {
            const timestamp = Date.now();
            const safeName = file.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]/g, '_');
            
            // Obtener el registro correspondiente al archivo que se está subiendo
            const record = records[targetIdx];
            let storagePath = "";
            
            if (record?.is_general) {
                // Documentos del contratista principal (encabezado o subfilas)
                storagePath = `${projectId}/compliance/contratista/${timestamp}_${safeName}`;
            } else if (record?.is_sub_doc || record?.subcontractor_name) {
                // Si es un documento de subcontratista, guardarlo en su folder correspondiente
                const subName = record.subcontractor_name || "Sin_Nombre";
                const safeSubName = subName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]/g, '_');
                storagePath = `${projectId}/compliance/subcontractors/${safeSubName}/${timestamp}_${safeName}`;
            } else {
                // Si es un documento del contratista general, guardarlo en el folder de contratista
                storagePath = `${projectId}/compliance/contratista/${timestamp}_${safeName}`;
            }

            const { error: storageErr } = await supabase.storage.from("project-documents").upload(storagePath, file);
            if (storageErr) throw storageErr;
            
            const { data: urlData } = supabase.storage.from("project-documents").getPublicUrl(storagePath);
            const newFile: ComplianceFile = {
                url: urlData.publicUrl,
                name: file.name,
                uploaded_at: new Date().toISOString(),
            };

            setRecords(prev => {
                if (targetIdx < 0 || targetIdx >= prev.length) return prev;
                const next = [...prev];
                const existingFiles = getRecordFiles(next[targetIdx]);
                const updatedFiles = [newFile, ...existingFiles];
                next[targetIdx] = {
                    ...next[targetIdx],
                    files: updatedFiles,
                    file_url: newFile.url,
                    file_name: newFile.name,
                };
                return next;
            });
            if (onDirty) onDirty();

            // Registrar en project_documents para que aparezca en el explorador de archivos
            await supabase.from("project_documents").insert({
                project_id: projectId,
                file_name: file.name,
                doc_type: "compliance",
                section: "compliance",
                storage_path: storagePath,
            });
            
        } catch (err) {
            console.error(err);
            alert("Error al subir archivo");
        } finally {
            setLoading(false);
            setUploadTargetIdx(null);
            if (fileInputRef.current) fileInputRef.current.value = "";
        }
    };

    const removeFileFromRecord = (idx: number, fileIdx: number) => {
        setRecords(prev => {
            if (idx < 0 || idx >= prev.length) return prev;
            const next = [...prev];
            const currentFiles = getRecordFiles(next[idx]);
            const updatedFiles = currentFiles.filter((_, i) => i !== fileIdx);
            next[idx] = {
                ...next[idx],
                files: updatedFiles,
                file_url: updatedFiles[0]?.url || "",
                file_name: updatedFiles[0]?.name || "",
            };
            return next;
        });
        if (onDirty) onDirty();
    };

    const addRecord = (current?: ComplianceRecord[], silent?: boolean) => {
        const base = current ?? records;
        setRecords([...base, buildNewRecord()]);
        if (!silent && onDirty) onDirty();
    };

    const addGeneralContractor = () => {
        const parentIdx = records.length;
        const parent = buildNewRecord(COMPLIANCE_DOCS[0], "", false, false, "", true);
        const firstSubDoc = buildNewRecord(COMPLIANCE_DOCS[0], "", true, false, "", true);
        setRecords([...records, parent, firstSubDoc]);
        setExpandedRows(prev => ({ ...prev, [parentIdx]: true }));
        if (onDirty) onDirty();
    };

    const removeRecord = (idx: number) => {
        const target = records[idx];
        const isGroupParent = Boolean(target && !target.is_sub_doc && (target.is_subcontractor || target.is_general || target.doc_type === "Subcontratos"));
        let endIdx = idx + 1;
        if (isGroupParent) {
            while (endIdx < records.length && records[endIdx].is_sub_doc) {
                endIdx++;
            }
        }
        const childCount = endIdx - idx - 1;
        if (childCount > 0) {
            const label = target.subcontractor_name?.trim() || (target.is_general ? "este contratista" : "este subcontratista");
            if (!confirm(`¿Eliminar "${label}" junto con sus ${childCount} documento(s) en subfilas?`)) {
                return;
            }
        }
        const newList = records.filter((_, i) => i < idx || i >= endIdx);
        setRecords(newList);
        if (onDirty) onDirty();
    };

    const toggleExpand = (idx: number) => {
        setExpandedRows(prev => ({ ...prev, [idx]: !prev[idx] }));
    };

    const addSubcontractor = (parentIdx: number) => {
        const newList = [...records];
        // Insert sub-record right after the parent or after its existing children
        let insertPos = parentIdx + 1;
        while (insertPos < newList.length && newList[insertPos].is_sub_doc) {
            insertPos++;
        }
        newList.splice(insertPos, 0, buildNewRecord(COMPLIANCE_DOCS[0], "", true));
        setRecords(newList);
        setExpandedRows(prev => ({ ...prev, [parentIdx]: true }));
        if (onDirty) onDirty();
    };

    const addSubDoc = (parentIdx: number) => {
        const newList = [...records];
        const parent = newList[parentIdx];
        // Insertar subregistro justo después del padre o de sus hijos existentes
        let insertPos = parentIdx + 1;
        while (insertPos < newList.length && newList[insertPos].is_sub_doc) {
            insertPos++;
        }
        // El subregistro se vincula usando el mismo nombre y bandera is_general que el padre
        newList.splice(
            insertPos,
            0,
            buildNewRecord(COMPLIANCE_DOCS[0], parent.subcontractor_name || "", true, false, "", Boolean(parent.is_general))
        );
        setRecords(newList);
        setExpandedRows(prev => ({ ...prev, [parentIdx]: true }));
        if (onDirty) onDirty();
    };

    const updateRecord = (idx: number, field: string, value: any) => {
        const newList = [...records];
        (newList[idx] as any)[field] = value;

        // Mantener sincronizado el nombre en las subfilas del mismo encabezado para preservar la agrupación
        const current = newList[idx];
        if (field === "subcontractor_name" && !current.is_sub_doc && (current.is_subcontractor || current.is_general || current.doc_type === "Subcontratos")) {
            for (let i = idx + 1; i < newList.length && newList[i].is_sub_doc; i++) {
                newList[i] = { ...newList[i], subcontractor_name: value };
            }
        }

        setRecords(newList);
        if (onDirty) onDirty();
    };


    const saveData = async (silent = false) => {
        if (!projectId) return;

        try {
            const { data: existingRecords, error: fetchError } = await supabase.from("labor_compliance").select("id").eq("project_id", projectId);
            if (fetchError) throw fetchError;
            const existingIds = existingRecords?.map(r => r.id) || [];

            const updates = [];
            const inserts = [];

            for (const r of records) {
                // Remove id to allow updating properly
                const id = (r as any).id;
                const recordFiles = getRecordFiles(r);
                const payload = {
                    project_id: projectId,
                    doc_type: r.doc_type,
                    date_received: r.date_received || null,
                    date_expiry: r.date_expiry || null,
                    date_validated: r.date_validated || null,
                    status: r.status,
                    subcontractor_name: r.subcontractor_name,
                    subcontract_number: r.subcontract_number || null,
                    is_sub_doc: r.is_sub_doc,
                    is_subcontractor: r.is_subcontractor || false,
                    is_general: r.is_general || false,
                    custom_doc_name: r.custom_doc_name || null,
                    email_sent_14d: r.email_sent_14d || false,
                    file_url: recordFiles[0]?.url || null,
                    file_name: recordFiles[0]?.name || null,
                    files: recordFiles,
                    assigned_items: r.assigned_items || null,
                    payment_plan_dates: r.payment_plan_dates || [],
                };

                if (id) {
                    updates.push({ id, ...payload });
                } else {
                    inserts.push(payload);
                }
            }

            const currentIds = updates.map(u => u.id);
            const idsToDelete = existingIds.filter(id => !currentIds.includes(id));

            if (idsToDelete.length > 0) {
                const { error: delError } = await supabase.from("labor_compliance").delete().in("id", idsToDelete);
                if (delError) throw delError;
            }

            if (updates.length > 0) {
                const { error: updateError } = await supabase.from("labor_compliance").upsert(updates, { onConflict: "id" });
                if (updateError) throw updateError;
            }

            if (inserts.length > 0) {
                const { error: insertError } = await supabase.from("labor_compliance").insert(inserts);
                if (insertError) throw insertError;
            }

            if (!silent) alert("Cumplimiento actualizado");
            await fetchCompliance(); // Refresh IDs
            if (onSaved) onSaved();

        } catch (error: any) {
            console.error("Save error:", error);
            if (!silent) alert("Error: " + error.message);
        }
    };

    useImperativeHandle(ref, () => ({ save: () => saveData(true) }));

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!projectId) return;
        setLoading(true);
        await saveData(false);
        setLoading(false);
    };

    // Handle TAB on the last cell of each row → add new row
    const handleLastCellTab = (e: React.KeyboardEvent, idx: number) => {
        if (e.key === "Tab" && !e.shiftKey && idx === records.length - 1) {
            e.preventDefault();
            addRecord();
            setTimeout(() => {
                // Focus first input of new row
                if (lastRowRef.current) {
                    const firstSelect = lastRowRef.current.querySelector("select");
                    if (firstSelect) (firstSelect as HTMLElement).focus();
                }
            }, 50);
        }
    };

    const renderDocumentCell = (record: ComplianceRecord, rowIdx: number, compact = false) => {
        const files = getRecordFiles(record);
        const iconSize = compact ? 14 : 16;
        const removeSize = compact ? 12 : 13;

        return (
            <div className="flex flex-col items-center justify-center gap-1 min-w-[90px]">
                {files.length > 0 && (
                    <div className="flex flex-col gap-1 w-full max-w-[170px]">
                        {files.map((f, fIdx) => {
                            const uploadedLabel = f.uploaded_at
                                ? ` (${new Date(f.uploaded_at).toLocaleDateString('es-PR')})`
                                : '';
                            return (
                                <div
                                    key={`${f.url}-${fIdx}`}
                                    className={`flex items-center justify-between gap-1 px-1.5 py-0.5 rounded border text-[10px] ${
                                        fIdx === 0
                                            ? 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-semibold'
                                            : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                                    }`}
                                >
                                    <a
                                        href={f.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="flex items-center gap-1 min-w-0 flex-1 hover:underline"
                                        title={`Ver: ${f.name || 'Documento'}${uploadedLabel}`}
                                    >
                                        <FileText size={iconSize - 2} className="shrink-0" />
                                        <span className="truncate">{f.name || `Doc #${files.length - fIdx}`}</span>
                                    </a>
                                    <button
                                        type="button"
                                        onClick={() => removeFileFromRecord(rowIdx, fIdx)}
                                        className="text-slate-300 hover:text-red-500 shrink-0"
                                        title="Quitar este archivo"
                                    >
                                        <X size={removeSize} />
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                )}
                <button
                    type="button"
                    onClick={() => {
                        setUploadTargetIdx(rowIdx);
                        if (fileInputRef.current) fileInputRef.current.click();
                    }}
                    className={`inline-flex items-center gap-1 transition-colors rounded px-1.5 py-0.5 ${
                        files.length > 0
                            ? 'text-[10px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-900/20 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                            : 'text-slate-400 hover:text-blue-500 p-1'
                    }`}
                    title={files.length > 0 ? "Subir nuevo archivo sin borrar los anteriores" : "Adjuntar documento"}
                >
                    <Upload size={files.length > 0 ? 12 : iconSize} />
                    {files.length > 0 && <span>Subir otro</span>}
                </button>
            </div>
        );
    };

    return (
        <div className="w-full space-y-6">
            <div className="sticky top-0 z-40 bg-[#F8FAFC]/95 dark:bg-[#020617]/95 backdrop-blur-md pt-6 pb-4 -mx-4 px-4 md:-mx-8 md:px-8 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between mb-6">
                <h2 className="text-xl font-bold flex items-center gap-2">
                    <ShieldCheck className="text-primary" />
                    Cumplimiento Laboral
                </h2>
                <div className="flex gap-2">
                    {/* Los botones ahora son flotantes para mayor accesibilidad */}
                </div>
            </div>

            <input 
                type="file" 
                ref={fileInputRef} 
                className="hidden" 
                onChange={handleFileUpload} 
                accept=".pdf,.jpg,.jpeg,.png"
            />

            <div className="card border-none shadow-sm bg-white dark:bg-slate-900 p-0 overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
                                <th className="text-center px-2 py-3 text-[11px] font-extrabold text-slate-400 uppercase tracking-wider w-16">#</th>
                                <th className="text-center px-2 py-3 text-[11px] font-extrabold text-slate-400 uppercase tracking-wider w-24">Subcontratista</th>
                                <th className="text-left px-4 py-3 text-[11px] font-extrabold text-slate-400 uppercase tracking-wider w-48">Contrat/sub</th>
                                <th className="text-left px-4 py-3 text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">Tipo de Documento</th>
                                <th className="text-left px-4 py-3 text-[11px] font-extrabold text-slate-400 uppercase tracking-wider w-40">Fecha Recibido</th>
                                <th className="text-left px-4 py-3 text-[11px] font-extrabold text-slate-400 uppercase tracking-wider w-44">Fecha Vencimiento</th>
                                <th className="text-left px-4 py-3 text-[11px] font-extrabold text-slate-400 uppercase tracking-wider w-36">Estatus</th>
                                <th className="text-center px-4 py-3 text-[11px] font-extrabold text-slate-400 uppercase tracking-wider w-16">Estado</th>
                                <th className="text-center px-4 py-3 text-[11px] font-extrabold text-slate-400 uppercase tracking-wider w-16">Documento</th>
                                <th className="w-10 px-2 py-3"></th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {records.map((r, idx) => {
                                if (r.is_sub_doc) return null; // Root items only here

                                const expired = isExpired(r.date_expiry, dateSubstantialCompletion);
                                const isLast = idx === records.length - 1;
                                const isSubcontracts = r.doc_type === "Subcontratos";
                                const isGeneralParent = Boolean(r.is_general && !r.is_subcontractor);
                                const isOtros = r.doc_type === "Otros";
                                const isExpanded = expandedRows[idx];

                                return (
                                    <Fragment key={idx}>
                                        {isGeneralParent ? (
                                            /* ── Fila compacta de Contratista Principal con subfilas (sin marcar como subcontratista ni mostrar Añadir Partidas) ── */
                                            <tr
                                                ref={(el) => { rowRefs.current[idx] = el; if (isLast) lastRowRef.current = el; }}
                                                className={`hover:bg-blue-50/40 dark:hover:bg-blue-900/10 transition-colors bg-blue-50/20 dark:bg-blue-900/5 border-l-4 border-l-blue-500 ${highlightedIdx === idx ? 'ring-2 ring-inset ring-red-500 bg-red-100/80 dark:bg-red-900/30' : ''}`}
                                            >
                                                {/* Índice */}
                                                <td className="px-2 py-2 text-center w-16">
                                                    <span className="text-slate-400 font-mono text-xs">{idx + 1}</span>
                                                </td>

                                                {/* Indicador de Contratista Principal (no subcontratista) */}
                                                <td className="px-2 py-2 text-center">
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
                                                        Contratista
                                                    </span>
                                                </td>

                                                {/* Nombre del Contratista */}
                                                <td className="px-4 py-2">
                                                    <input
                                                        type="text"
                                                        placeholder="Nombre del contratista"
                                                        className="input-field text-sm font-bold w-full text-black border-blue-300"
                                                        style={{ backgroundColor: '#66FF99' }}
                                                        value={r.subcontractor_name || ""}
                                                        onChange={(e) => updateRecord(idx, 'subcontractor_name', e.target.value)}
                                                    />
                                                </td>

                                                {/* Expandir / Contraer */}
                                                <td className="px-4 py-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleExpand(idx)}
                                                        className="flex items-center gap-1.5 text-xs text-blue-600 hover:bg-blue-100 dark:text-blue-400 dark:hover:bg-blue-900/30 px-2 py-1 rounded transition-colors font-semibold"
                                                        title={isExpanded ? "Contraer documentos" : "Expandir documentos"}
                                                    >
                                                        <Plus size={14} className={`transform transition-transform ${isExpanded ? 'rotate-45' : ''}`} />
                                                        {isExpanded ? "Contraer" : "Ver Documentos"}
                                                    </button>
                                                </td>

                                                {/* Botón Añadir Documento (sin Añadir Partidas) */}
                                                <td className="px-4 py-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => addSubDoc(idx)}
                                                        className="text-[10px] font-bold text-blue-700 bg-blue-100 hover:bg-blue-200 dark:bg-blue-900/30 dark:text-blue-300 dark:hover:bg-blue-900/50 px-2 py-1.5 rounded flex items-center gap-1 whitespace-nowrap transition-colors"
                                                        title="Añadir documento del contratista"
                                                    >
                                                        <Plus size={12} /> Añadir Documento
                                                    </button>
                                                </td>

                                                {/* Celdas vacías para mantener alineación */}
                                                <td className="px-4 py-2"></td>
                                                <td className="px-4 py-2"></td>
                                                <td className="px-4 py-2"></td>
                                                <td className="px-4 py-2"></td>

                                                {/* Eliminar */}
                                                <td className="px-2 py-2 text-center">
                                                    <button
                                                        type="button"
                                                        onClick={() => removeRecord(idx)}
                                                        className="text-slate-300 hover:text-red-500 transition-colors p-1 rounded-md hover:bg-red-50"
                                                        title="Eliminar contratista y sus documentos"
                                                    >
                                                        <Trash2 size={16} />
                                                    </button>
                                                </td>
                                            </tr>
                                        ) : r.is_subcontractor ? (
                                            /* ── Fila compacta: sólo índice · checkbox · nombre en Contrat/sub · expandir en Tipo · añadir doc en Recibido ── */
                                            <tr
                                                ref={(el) => { rowRefs.current[idx] = el; if (isLast) lastRowRef.current = el; }}
                                                className={`hover:bg-emerald-50/40 dark:hover:bg-emerald-900/10 transition-colors bg-emerald-50/20 dark:bg-emerald-900/5 border-l-4 border-l-emerald-400 ${highlightedIdx === idx ? 'ring-2 ring-inset ring-red-500 bg-red-100/80 dark:bg-red-900/30' : ''}`}
                                            >
                                                {/* Index / Número de Subcontrato manual (1) */}
                                                <td className="px-2 py-2 text-center w-16">
                                                    <input
                                                        type="text"
                                                        placeholder={`${idx + 1}`}
                                                        className="w-12 text-center bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg py-1 px-1 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition-all shadow-sm"
                                                        value={r.subcontract_number ?? ""}
                                                        onChange={(e) => updateRecord(idx, 'subcontract_number', e.target.value)}
                                                        title="Número del subcontrato (editable manualmente)"
                                                    />
                                                </td>

                                                {/* Checkbox marcado (2) */}
                                                <td className="px-2 py-2 text-center">
                                                    <input
                                                        type="checkbox"
                                                        checked={true}
                                                        onChange={() => {
                                                            updateRecord(idx, 'is_subcontractor', false);
                                                            setExpandedRows(prev => ({ ...prev, [idx]: false }));
                                                        }}
                                                        className="w-4 h-4 rounded text-primary focus:ring-primary cursor-pointer"
                                                        title="Desmarcar subcontratista"
                                                    />
                                                </td>

                                                {/* Celda del Nombre - Contrat/sub (3) */}
                                                <td className="px-4 py-2">
                                                     <input
                                                         type="text"
                                                         placeholder="Nombre del subcontratista"
                                                         className="input-field text-sm font-bold w-full text-black border-emerald-300"
                                                         style={{ backgroundColor: '#66FF99' }}
                                                         value={r.subcontractor_name || ""}
                                                         onChange={(e) => updateRecord(idx, 'subcontractor_name', e.target.value)}
                                                     />
                                                </td>

                                                {/* Botón de expandir/contraer - Tipo de Documento (4) */}
                                                <td className="px-4 py-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleExpand(idx)}
                                                        className="flex items-center gap-1.5 text-xs text-emerald-600 hover:bg-emerald-100 dark:hover:bg-emerald-900/30 px-2 py-1 rounded transition-colors font-semibold"
                                                        title={isExpanded ? "Contraer documentos" : "Expandir documentos"}
                                                    >
                                                        <Plus size={14} className={`transform transition-transform ${isExpanded ? 'rotate-45' : ''}`} />
                                                        {isExpanded ? "Contraer" : "Ver Documentos"}
                                                    </button>
                                                </td>

                                                {/* Botón Añadir Documento y Partidas - Fecha Recibido (5) */}
                                                <td className="px-4 py-2">
                                                    <div className="flex gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => addSubDoc(idx)}
                                                            className="text-[10px] font-bold text-emerald-700 bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-900/20 dark:hover:bg-emerald-900/40 px-2 py-1.5 rounded flex items-center gap-1 whitespace-nowrap transition-colors"
                                                            title="Añadir documento del subcontratista"
                                                        >
                                                            <Plus size={12} /> Añadir Documento
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setActiveSubcontractModal(idx)}
                                                            className="text-[10px] font-bold text-amber-700 bg-amber-100 hover:bg-amber-200 dark:bg-amber-900/20 dark:hover:bg-amber-900/40 px-2 py-1.5 rounded flex items-center gap-1 whitespace-nowrap transition-colors"
                                                            title="Añadir partidas al subcontrato"
                                                        >
                                                            <ListChecks size={12} /> Añadir Partidas
                                                        </button>
                                                    </div>
                                                </td>

                                                {/* Celdas vacías para mantener alineada la estructura (6, 7, 8, 9) */}
                                                <td className="px-4 py-2"></td>
                                                <td className="px-4 py-2"></td>
                                                <td className="px-4 py-2"></td>
                                                <td className="px-4 py-2"></td>

                                                {/* Eliminar (10) */}
                                                <td className="px-2 py-2 text-center">
                                                    <button
                                                        type="button"
                                                        onClick={() => removeRecord(idx)}
                                                        className="text-slate-300 hover:text-red-500 transition-colors p-1 rounded-md hover:bg-red-50"
                                                        title="Eliminar subcontratista"
                                                    >
                                                        <Trash2 size={16} />
                                                    </button>
                                                </td>
                                            </tr>
                                        ) : (
                                            /* ── Fila normal ── */
                                            <tr
                                                ref={(el) => { rowRefs.current[idx] = el; if (isLast) lastRowRef.current = el; }}
                                                className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors group ${isSubcontracts ? 'bg-slate-50/50 dark:bg-slate-800/30' : ''} ${highlightedIdx === idx ? 'ring-2 ring-inset ring-red-500 bg-red-100/80 dark:bg-red-900/30' : ''}`}
                                            >
                                                {/* Index */}
                                                <td className="px-2 py-2 text-center w-16">
                                                    {isSubcontracts ? (
                                                        <input
                                                            type="text"
                                                            placeholder={`${idx + 1}`}
                                                            className="w-12 text-center bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg py-1 px-1 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition-all shadow-sm"
                                                            value={r.subcontract_number ?? ""}
                                                            onChange={(e) => updateRecord(idx, 'subcontract_number', e.target.value)}
                                                            title="Número del subcontrato (editable manualmente)"
                                                        />
                                                    ) : (
                                                        <span className="text-slate-400 font-mono text-xs">{idx + 1}</span>
                                                    )}
                                                </td>

                                                {/* Checkbox desmarcado */}
                                                <td className="px-2 py-2 text-center">
                                                    <input
                                                        type="checkbox"
                                                        checked={false}
                                                        onChange={() => {
                                                            updateRecord(idx, 'is_subcontractor', true);
                                                            setExpandedRows(prev => ({ ...prev, [idx]: true }));
                                                        }}
                                                        className="w-4 h-4 rounded text-primary focus:ring-primary cursor-pointer"
                                                        title="Marcar como subcontratista"
                                                    />
                                                </td>

                                                {/* Contrat/sub */}
                                                <td className="px-4 py-2 text-primary font-bold">
                                                    <input
                                                        type="text"
                                                        placeholder={isSubcontracts ? "General / Subcontratos" : "Contrat/sub"}
                                                        className={`input-field text-xs w-full text-black ${isSubcontracts ? 'font-black border-primary/20' : ''}`}
                                                        style={{ backgroundColor: '#66FF99' }}
                                                        value={r.subcontractor_name || ""}
                                                        onChange={(e) => updateRecord(idx, 'subcontractor_name', e.target.value)}
                                                    />
                                                </td>

                                                {/* Tipo de Documento */}
                                                <td className="px-4 py-2">
                                                    <div className="flex flex-col gap-1.5">
                                                        <div className="flex items-center gap-2">
                                                            {isSubcontracts && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => toggleExpand(idx)}
                                                                    className="text-primary hover:bg-primary/10 p-1 rounded transition-colors"
                                                                    title={isExpanded ? "Contraer" : "Expandir subcontratos"}
                                                                >
                                                                    <Plus size={14} className={`transform transition-transform ${isExpanded ? 'rotate-45' : ''}`} />
                                                                </button>
                                                            )}
                                                            <select
                                                                className={`input-field text-sm font-semibold w-full text-black ${isSubcontracts ? 'text-primary' : ''}`}
                                                                style={{ backgroundColor: '#66FF99' }}
                                                                value={r.doc_type || ""}
                                                                onChange={(e) => updateRecord(idx, 'doc_type', e.target.value)}
                                                            >
                                                                {COMPLIANCE_DOCS.map(doc => (
                                                                    <option key={doc} value={doc}>{doc}</option>
                                                                ))}
                                                            </select>
                                                        </div>
                                                        {isOtros && (
                                                            <input
                                                                type="text"
                                                                placeholder="Especifique el nombre del documento"
                                                                className="input-field text-[11px] w-full bg-blue-50 border-blue-200"
                                                                value={r.custom_doc_name || ""}
                                                                onChange={(e) => updateRecord(idx, 'custom_doc_name', e.target.value)}
                                                            />
                                                        )}
                                                    </div>
                                                </td>

                                                {/* Fecha Recibido */}
                                                <td className="px-4 py-2">
                                                    {!isSubcontracts && (
                                                        <input
                                                            type="date"
                                                            className="input-field text-xs w-full text-black"
                                                            style={{ backgroundColor: '#66FF99' }}
                                                            value={r.date_received || ""}
                                                            onChange={(e) => updateRecord(idx, 'date_received', e.target.value)}
                                                        />
                                                    )}
                                                    {isSubcontracts && (
                                                        <button
                                                            type="button"
                                                            onClick={() => addSubcontractor(idx)}
                                                            className="text-[10px] font-bold text-primary hover:underline flex items-center gap-1"
                                                        >
                                                            <Plus size={12} /> Añadir Subcontratista
                                                        </button>
                                                    )}
                                                </td>

                                                {/* Fecha Vencimiento */}
                                                <td className="px-4 py-2">
                                                    {!isSubcontracts && (
                                                        <div className="flex flex-col gap-1">
                                                            <div className="flex gap-1 items-center">
                                                                <input
                                                                    type={r.date_expiry === 'N/A' ? 'text' : 'date'}
                                                                    disabled={r.date_expiry === 'N/A'}
                                                                    className={`input-field text-xs w-full text-black ${r.date_expiry === 'N/A' ? 'opacity-50' : ''}`}
                                                                    style={{ backgroundColor: '#66FF99' }}
                                                                    value={r.date_expiry || ""}
                                                                    onChange={(e) => updateRecord(idx, 'date_expiry', e.target.value)}
                                                                    onKeyDown={(e) => handleLastCellTab(e, idx)}
                                                                />
                                                                <label className="text-[10px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap">
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={r.date_expiry === 'N/A'}
                                                                        onChange={(e) => updateRecord(idx, 'date_expiry', e.target.checked ? 'N/A' : '')}
                                                                        className="w-3 h-3 rounded text-primary focus:ring-primary"
                                                                    />
                                                                    N/A
                                                                </label>
                                                            </div>
                                                            {r.doc_type === "Póliza del Fondo del Seguro del Estado" && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setActivePaymentPlanModal(idx)}
                                                                    className="text-[9px] font-bold text-blue-700 bg-blue-100 hover:bg-blue-200 dark:bg-blue-900/20 dark:hover:bg-blue-900/40 px-2 py-1 rounded transition-colors"
                                                                >
                                                                    + Planes de Pago {(r.payment_plan_dates || []).length > 0 ? `(${(r.payment_plan_dates || []).length})` : ""}
                                                                </button>
                                                            )}
                                                        </div>
                                                    )}
                                                </td>

                                                {/* Estatus */}
                                                <td className="px-4 py-2">
                                                    {!isSubcontracts && (
                                                        <select
                                                            className="input-field text-xs w-full text-black"
                                                            style={{ backgroundColor: '#66FF99' }}
                                                            value={r.status || ""}
                                                            onChange={(e) => updateRecord(idx, 'status', e.target.value)}
                                                            onKeyDown={(e) => handleLastCellTab(e, idx)}
                                                        >
                                                            {COMPLIANCE_STATUSES.map(s => (
                                                                <option key={s} value={s}>{s}</option>
                                                            ))}
                                                        </select>
                                                    )}
                                                </td>

                                                {/* Indicador de vencimiento */}
                                                <td className="px-4 py-2 text-center">
                                                    {!isSubcontracts && (
                                                        <div className="flex items-center justify-center">
                                                            <div
                                                                title={expired ? "Documento vencido" : r.date_expiry ? "Vigente" : "Sin fecha de vencimiento"}
                                                                style={{
                                                                    width: 18, height: 18, borderRadius: "50%",
                                                                    backgroundColor: expired ? "#ef4444" : r.date_expiry ? "#22c55e" : "#d1d5db",
                                                                    boxShadow: expired ? "0 0 6px 2px rgba(239,68,68,0.45)" : r.date_expiry ? "0 0 6px 2px rgba(34,197,94,0.35)" : "none",
                                                                    transition: "background-color 0.3s, box-shadow 0.3s", flexShrink: 0,
                                                                }}
                                                            />
                                                        </div>
                                                    )}
                                                </td>

                                                {/* Documento */}
                                                <td className="px-2 py-2 text-center">
                                                    {!isSubcontracts && renderDocumentCell(r, idx, false)}
                                                </td>

                                                {/* Eliminar */}
                                                <td className="px-2 py-2 text-center">
                                                    <button type="button" onClick={() => removeRecord(idx)} className="text-slate-300 hover:text-red-500 transition-colors p-1 rounded-md hover:bg-red-50" title="Eliminar fila">
                                                        <Trash2 size={16} />
                                                    </button>
                                                </td>
                                            </tr>
                                        )}

                                        {/* Subregistros (documentos del contratista o subcontratista) si está expandido */}
                                        {(isSubcontracts || r.is_subcontractor || isGeneralParent) && isExpanded && records.map((sub, sidx) => {
                                            const isActualChild = sidx > idx && sub.is_sub_doc &&
                                                !records.slice(idx + 1, sidx).some(m => !m.is_sub_doc);
                                            if (!isActualChild) return null;

                                            const subExpired = isExpired(sub.date_expiry, dateSubstantialCompletion);
                                            const subIsOtros = sub.doc_type === "Otros";
                                            const isGeneralSub = Boolean(isGeneralParent || sub.is_general);

                                            return (
                                                <tr
                                                    key={`sub-${sidx}`}
                                                    ref={(el) => { rowRefs.current[sidx] = el; }}
                                                    className={`${isGeneralSub ? 'bg-blue-50/20 dark:bg-blue-900/5 border-l-4 border-l-blue-300' : 'bg-emerald-50/20 dark:bg-emerald-900/5 border-l-4 border-l-emerald-200'} animate-in slide-in-from-top-1 duration-200 ${highlightedIdx === sidx ? 'ring-2 ring-inset ring-red-500 bg-red-100/80 dark:bg-red-900/30' : ''}`}
                                                >
                                                    {/* Sangría (2 celdas vacías = índice + checkbox) */}
                                                    <td colSpan={2} className="px-2 py-2 text-center">
                                                        <span className={`${isGeneralSub ? 'text-blue-500' : 'text-emerald-400'} text-xs pl-4`}>↳</span>
                                                    </td>

                                                    {/* Tipo de Documento — ocupa el espacio del nombre (1 col) */}
                                                    <td className="px-4 py-2" colSpan={2}>
                                                        <div className="flex flex-col gap-1">
                                                            <select
                                                                className={`input-field text-xs font-semibold w-full bg-white ${isGeneralSub ? 'border-blue-200' : 'border-emerald-200'}`}
                                                                value={sub.doc_type || ""}
                                                                onChange={(e) => updateRecord(sidx, 'doc_type', e.target.value)}
                                                            >
                                                                {COMPLIANCE_DOCS.filter(d => d !== "Subcontratos").map(doc => (
                                                                    <option key={doc} value={doc}>{doc}</option>
                                                                ))}
                                                            </select>
                                                            {subIsOtros && (
                                                                <input
                                                                    type="text"
                                                                    placeholder="Nombre del documento"
                                                                    className="input-field text-[10px] w-full bg-blue-50 border-blue-200"
                                                                    value={sub.custom_doc_name || ""}
                                                                    onChange={(e) => updateRecord(sidx, 'custom_doc_name', e.target.value)}
                                                                />
                                                            )}
                                                        </div>
                                                    </td>

                                                    {/* Fecha Recibido */}
                                                    <td className="px-4 py-2">
                                                        <input
                                                            type="date"
                                                            className="input-field text-xs w-full"
                                                            value={sub.date_received || ""}
                                                            onChange={(e) => updateRecord(sidx, 'date_received', e.target.value)}
                                                        />
                                                    </td>

                                                    {/* Fecha Vencimiento */}
                                                    <td className="px-4 py-2">
                                                        <div className="flex flex-col gap-1">
                                                            <div className="flex gap-1 items-center">
                                                                <input
                                                                    type={sub.date_expiry === 'N/A' ? 'text' : 'date'}
                                                                    disabled={sub.date_expiry === 'N/A'}
                                                                    className={`input-field text-xs w-full text-black ${sub.date_expiry === 'N/A' ? 'opacity-50' : ''}`}
                                                                    style={{ backgroundColor: '#66FF99' }}
                                                                    value={sub.date_expiry || ""}
                                                                    onChange={(e) => updateRecord(sidx, 'date_expiry', e.target.value)}
                                                                />
                                                                <label className="text-[10px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap">
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={sub.date_expiry === 'N/A'}
                                                                        onChange={(e) => updateRecord(sidx, 'date_expiry', e.target.checked ? 'N/A' : '')}
                                                                        className="w-3 h-3 rounded text-primary focus:ring-primary"
                                                                    />
                                                                    N/A
                                                                </label>
                                                            </div>
                                                            {sub.doc_type === "Póliza del Fondo del Seguro del Estado" && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setActivePaymentPlanModal(sidx)}
                                                                    className="text-[9px] font-bold text-blue-700 bg-blue-100 hover:bg-blue-200 dark:bg-blue-900/20 dark:hover:bg-blue-900/40 px-2 py-1 rounded transition-colors"
                                                                >
                                                                    + Planes de Pago {(sub.payment_plan_dates || []).length > 0 ? `(${(sub.payment_plan_dates || []).length})` : ""}
                                                                </button>
                                                            )}
                                                        </div>
                                                    </td>

                                                    {/* Estatus */}
                                                    <td className="px-4 py-2">
                                                        <select
                                                            className="input-field text-xs w-full text-black"
                                                            style={{ backgroundColor: '#66FF99' }}
                                                            value={sub.status || ""}
                                                            onChange={(e) => updateRecord(sidx, 'status', e.target.value)}
                                                        >
                                                            {COMPLIANCE_STATUSES.map(s => (
                                                                <option key={s} value={s}>{s}</option>
                                                            ))}
                                                        </select>
                                                    </td>

                                                    {/* Indicador de expiración */}
                                                    <td className="px-4 py-2 text-center">
                                                        <div className="flex items-center justify-center">
                                                            <div style={{
                                                                width: 14, height: 14, borderRadius: "50%",
                                                                backgroundColor: subExpired ? "#ef4444" : sub.date_expiry ? "#22c55e" : "#d1d5db",
                                                                boxShadow: subExpired ? "0 0 4px 1px rgba(239,68,68,0.4)" : sub.date_expiry ? "0 0 4px 1px rgba(34,197,94,0.35)" : "none"
                                                            }} />
                                                        </div>
                                                    </td>

                                                    {/* Archivo */}
                                                    <td className="px-2 py-2 text-center">
                                                        {renderDocumentCell(sub, sidx, true)}
                                                    </td>

                                                    {/* Eliminar subregistro */}
                                                    <td className="px-2 py-2 text-center">
                                                        <button type="button" onClick={() => removeRecord(sidx)} className="text-slate-300 hover:text-red-500 transition-colors">
                                                            <Trash2 size={14} />
                                                        </button>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </Fragment>
                                );
                            })}
                            <tr>
                                <td colSpan={10} className="px-4 py-3 border-t border-slate-100 dark:border-slate-800">
                                    <div className="flex flex-wrap items-center gap-4">
                                        <button
                                            type="button"
                                            onClick={() => addRecord()}
                                            className="text-xs font-bold text-primary hover:underline flex items-center gap-1"
                                        >
                                            <Plus size={14} />
                                            Nuevo Registro
                                        </button>
                                        <button
                                            type="button"
                                            onClick={addGeneralContractor}
                                            className="text-xs font-bold text-blue-600 hover:underline dark:text-blue-400 flex items-center gap-1"
                                            title="Agregar un contratista principal con subfilas para sus documentos"
                                        >
                                            <Plus size={14} />
                                            Contratista Principal (con subfilas)
                                        </button>
                                    </div>
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>

                {/* Footer hint */}
                <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40">
                    <p className="text-[11px] text-slate-400">
                        Presiona <kbd className="px-1 py-0.5 bg-slate-200 dark:bg-slate-700 rounded text-[10px] font-mono">Tab</kbd> en el último campo para añadir una nueva línea.
                        &nbsp;●&nbsp;<span className="text-green-500 font-semibold">Verde</span> = vigente &nbsp;●&nbsp;<span className="text-red-500 font-semibold">Rojo</span> = vencido &nbsp;●&nbsp;<span className="text-slate-400 font-semibold">Gris</span> = sin fecha
                    </p>
                </div>
            </div>
            <FloatingFormActions
                actions={[
                    {
                        label: "Imprimir",
                        icon: <Printer />,
                        onClick: () => window.print(),
                        description: "Imprimir esta sección de Cumplimiento",
                        variant: 'secondary' as const,
                        size: 'small' as const
                    },
                    {
                        label: loading ? "Guardando..." : "Guardar cambios",
                        icon: <Save />,
                        onClick: () => saveData(false),
                        description: "Actualizar y sincronizar todos los documentos de cumplimiento laboral y subcontratos",
                        variant: 'primary' as const,
                        disabled: loading
                    }
                ]}
            />
        <SubcontractItemsModal
            isOpen={activeSubcontractModal !== null}
            onClose={() => setActiveSubcontractModal(null)}
            projectId={projectId || ""}
            subcontractorName={activeSubcontractModal !== null ? records[activeSubcontractModal]?.subcontractor_name || "" : ""}
            assignedItems={activeSubcontractModal !== null ? records[activeSubcontractModal]?.assigned_items || [] : []}
            onSave={(items) => {
                if (activeSubcontractModal !== null) {
                    const newRecords = [...records];
                    newRecords[activeSubcontractModal].assigned_items = items;
                    setRecords(newRecords);
                    if (onDirty) onDirty();
                }
            }}
        />
        <PaymentPlansModal
            isOpen={activePaymentPlanModal !== null}
            onClose={() => setActivePaymentPlanModal(null)}
            paymentDates={activePaymentPlanModal !== null ? records[activePaymentPlanModal]?.payment_plan_dates || [] : []}
            docName={activePaymentPlanModal !== null ? (records[activePaymentPlanModal]?.subcontractor_name ? `${records[activePaymentPlanModal].doc_type} - ${records[activePaymentPlanModal].subcontractor_name}` : records[activePaymentPlanModal].doc_type) : ""}
            onSave={(dates) => {
                if (activePaymentPlanModal !== null) {
                    const today = new Date().toISOString().split('T')[0];
                    const validDates = [...dates].sort();
                    const futureDates = validDates.filter(d => d >= today);
                    const activeDate = futureDates.length > 0 ? futureDates[0] : (validDates.length > 0 ? validDates[validDates.length - 1] : "");
                    
                    const newRecords = [...records];
                    newRecords[activePaymentPlanModal].payment_plan_dates = dates;
                    if (activeDate) {
                        newRecords[activePaymentPlanModal].date_expiry = activeDate;
                    }
                    setRecords(newRecords);
                    if (onDirty) onDirty();
                }
            }}
        />
        </div>
    );
});

export default ComplianceForm;
