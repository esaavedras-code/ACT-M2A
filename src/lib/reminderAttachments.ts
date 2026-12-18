import { supabase } from "@/lib/supabase";

export type AttachmentType = "drawing" | "email" | "file";

export interface EmailMeta {
    from?: string;
    to?: string;
    subject?: string;
    date?: string;
    body?: string;
}

export interface ReminderAttachment {
    id: string;
    reminder_id: string;
    file_name: string;
    file_url: string;
    storage_path: string;
    attachment_type: AttachmentType;
    mime_type?: string | null;
    file_size?: number | null;
    uploaded_by?: string | null;
    email_meta?: EmailMeta | null;
    created_at: string;
}

export interface PendingAttachment {
    tempId: string;
    file: File;
    attachmentType: AttachmentType;
    emailMeta?: EmailMeta | null;
    previewUrl?: string;
}

export const REMINDER_ATTACHMENTS_BUCKET = "reminders-documents";
export const MAX_ATTACHMENT_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

const IMAGE_EXTENSIONS = new Set([
    "png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "tif", "tiff", "heic",
]);

const CAD_EXTENSIONS = new Set(["dwg", "dxf", "dwf", "dgn"]);

const EMAIL_EXTENSIONS = new Set(["eml", "msg", "mbox", "oft"]);

const TEXT_EXTENSIONS = new Set(["txt", "csv", "log", "json"]);

export const DRAWING_ACCEPT = ".png,.jpg,.jpeg,.gif,.webp,.svg,.bmp,.tif,.tiff,.dwg,.dxf,.dwf,.pdf,image/*";
export const EMAIL_ACCEPT = ".eml,.msg,.mbox,.oft,message/rfc822";
export const ALL_FILES_ACCEPT =
    ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.zip,.rar,.7z,.png,.jpg,.jpeg,.gif,.webp,.svg,.bmp,.tif,.tiff,.dwg,.dxf,.dwf,.eml,.msg,.mbox,.oft";

export function getFileExtension(fileName: string): string {
    const clean = (fileName || "").trim().toLowerCase();
    const dotIdx = clean.lastIndexOf(".");
    if (dotIdx === -1 || dotIdx === clean.length - 1) return "";
    return clean.slice(dotIdx + 1);
}

export function classifyAttachmentType(fileName: string, mimeType?: string | null): AttachmentType {
    const ext = getFileExtension(fileName);
    const mime = (mimeType || "").toLowerCase();

    if (
        EMAIL_EXTENSIONS.has(ext) ||
        mime === "message/rfc822" ||
        mime.includes("outlook") ||
        mime.includes("ms-outlook")
    ) {
        return "email";
    }

    if (IMAGE_EXTENSIONS.has(ext) || CAD_EXTENSIONS.has(ext) || mime.startsWith("image/")) {
        return "drawing";
    }

    return "file";
}

export function getAttachmentTypeLabel(type: AttachmentType): string {
    if (type === "drawing") return "Dibujo";
    if (type === "email") return "Email";
    return "Archivo";
}

export function isPreviewableImage(fileName: string, mimeType?: string | null): boolean {
    const ext = getFileExtension(fileName);
    const mime = (mimeType || "").toLowerCase();
    if (mime.startsWith("image/")) return true;
    return IMAGE_EXTENSIONS.has(ext);
}

export function isPreviewablePdf(fileName: string, mimeType?: string | null): boolean {
    const ext = getFileExtension(fileName);
    const mime = (mimeType || "").toLowerCase();
    return ext === "pdf" || mime === "application/pdf";
}

export function isEmlFile(fileName: string, mimeType?: string | null): boolean {
    const ext = getFileExtension(fileName);
    const mime = (mimeType || "").toLowerCase();
    return ext === "eml" || mime === "message/rfc822";
}

export function isTextFile(fileName: string, mimeType?: string | null): boolean {
    const ext = getFileExtension(fileName);
    const mime = (mimeType || "").toLowerCase();
    return TEXT_EXTENSIONS.has(ext) || mime.startsWith("text/");
}

export function sanitizeFileName(name: string): string {
    const trimmed = (name || "archivo").trim();
    const safe = trimmed
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .replace(/_+/g, "_");
    return safe || "archivo";
}

export function formatFileSize(bytes?: number | null): string {
    if (bytes === null || bytes === undefined || Number.isNaN(bytes) || bytes < 0) return "";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function validateAttachmentSize(file: File): string | null {
    if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
        return `El archivo "${file.name}" (${formatFileSize(file.size)}) supera el límite de 25 MB.`;
    }
    return null;
}

export function buildEmailAttachmentFile(meta: EmailMeta): { file: File; emailMeta: EmailMeta } {
    const subject = (meta.subject || "Sin asunto").trim();
    const from = (meta.from || "").trim();
    const to = (meta.to || "").trim();
    const date = (meta.date || new Date().toISOString()).trim();
    const body = (meta.body || "").trim();

    const lines: string[] = [];
    if (from) lines.push(`From: ${from}`);
    if (to) lines.push(`To: ${to}`);
    lines.push(`Subject: ${subject}`);
    lines.push(`Date: ${date}`);
    lines.push("MIME-Version: 1.0");
    lines.push("Content-Type: text/plain; charset=UTF-8");
    lines.push("Content-Transfer-Encoding: 8bit");
    lines.push("");
    lines.push(body);

    const content = lines.join("\r\n");
    const slug = sanitizeFileName(subject).replace(/\.+$/, "").slice(0, 50) || "sin_asunto";
    const fileName = `correo_${slug}.eml`;
    const file = new File([content], fileName, { type: "message/rfc822" });

    return {
        file,
        emailMeta: { from, to, subject, date, body },
    };
}

function decodeQuotedPrintable(input: string): string {
    return input
        .replace(/=\r?\n/g, "")
        .replace(/=([0-9A-Fa-f]{2})/g, (_, hex) => {
            try {
                return String.fromCharCode(parseInt(hex, 16));
            } catch {
                return `=${hex}`;
            }
        });
}

export function parseEmlContent(raw: string): EmailMeta {
    const text = (raw || "").replace(/\r\n/g, "\n");
    const splitIdx = text.indexOf("\n\n");
    const headerPart = splitIdx === -1 ? text : text.slice(0, splitIdx);
    const bodyPart = splitIdx === -1 ? "" : text.slice(splitIdx + 2);

    // Unir encabezados plegados (continuación con espacio o tab)
    const unfoldedLines: string[] = [];
    for (const line of headerPart.split("\n")) {
        if ((line.startsWith(" ") || line.startsWith("\t")) && unfoldedLines.length > 0) {
            unfoldedLines[unfoldedLines.length - 1] += " " + line.trim();
        } else {
            unfoldedLines.push(line);
        }
    }

    const headers: Record<string, string> = {};
    for (const line of unfoldedLines) {
        const colon = line.indexOf(":");
        if (colon === -1) continue;
        const key = line.slice(0, colon).trim().toLowerCase();
        const value = line.slice(colon + 1).trim();
        headers[key] = value;
    }

    let extractedBody = bodyPart;
    const contentType = headers["content-type"] || "";
    const boundaryMatch = contentType.match(/boundary="?([^";]+)"?/i);
    if (boundaryMatch && boundaryMatch[1]) {
        const parts = bodyPart.split(`--${boundaryMatch[1]}`);
        const textPlainPart = parts.find(p => /content-type:\s*text\/plain/i.test(p));
        if (textPlainPart) {
            const pSplit = textPlainPart.indexOf("\n\n");
            if (pSplit !== -1) {
                const pHeader = textPlainPart.slice(0, pSplit);
                let pBody = textPlainPart.slice(pSplit + 2).trim();
                if (/quoted-printable/i.test(pHeader)) {
                    pBody = decodeQuotedPrintable(pBody);
                }
                extractedBody = pBody;
            }
        }
    } else if (/quoted-printable/i.test(headers["content-transfer-encoding"] || "")) {
        extractedBody = decodeQuotedPrintable(bodyPart);
    }

    return {
        from: headers["from"] || undefined,
        to: headers["to"] || undefined,
        subject: headers["subject"] || undefined,
        date: headers["date"] || undefined,
        body: extractedBody.trim() || undefined,
    };
}

export async function uploadReminderAttachment(
    reminderId: string,
    file: File,
    uploadedBy: string,
    options?: { attachmentType?: AttachmentType; emailMeta?: EmailMeta | null }
): Promise<ReminderAttachment> {
    const sizeErr = validateAttachmentSize(file);
    if (sizeErr) throw new Error(sizeErr);

    const attachmentType = options?.attachmentType || classifyAttachmentType(file.name, file.type);
    const timestamp = Date.now();
    const rand = Math.random().toString(36).slice(2, 7);
    const safeName = sanitizeFileName(file.name);
    const storagePath = `${reminderId}/${timestamp}_${rand}_${safeName}`;

    const contentType = file.type || (attachmentType === "email" && getFileExtension(file.name) === "eml" ? "message/rfc822" : "application/octet-stream");

    const { error: upErr } = await supabase.storage
        .from(REMINDER_ATTACHMENTS_BUCKET)
        .upload(storagePath, file, { contentType, upsert: false });

    if (upErr) throw upErr;

    const { data: urlData } = supabase.storage
        .from(REMINDER_ATTACHMENTS_BUCKET)
        .getPublicUrl(storagePath);

    let emailMeta = options?.emailMeta || null;
    if (!emailMeta && isEmlFile(file.name, file.type) && file.size < 2 * 1024 * 1024) {
        try {
            const txt = await file.text();
            emailMeta = parseEmlContent(txt);
        } catch {
            // Continuar sin metadata si no se pudo leer el .eml
        }
    }

    const { data: att, error: dbErr } = await supabase
        .from("reminder_attachments")
        .insert({
            reminder_id: reminderId,
            file_name: file.name,
            file_url: urlData.publicUrl,
            storage_path: storagePath,
            attachment_type: attachmentType,
            mime_type: contentType,
            file_size: file.size,
            uploaded_by: uploadedBy || "Usuario",
            email_meta: emailMeta,
        })
        .select()
        .single();

    if (dbErr) {
        // Limpiar archivo en storage si falló el registro en BD
        await supabase.storage.from(REMINDER_ATTACHMENTS_BUCKET).remove([storagePath]).catch(() => {});
        throw dbErr;
    }

    return att as ReminderAttachment;
}

export async function deleteReminderAttachment(attachment: ReminderAttachment): Promise<void> {
    const { error: dbErr } = await supabase
        .from("reminder_attachments")
        .delete()
        .eq("id", attachment.id);

    if (dbErr) throw dbErr;

    if (attachment.storage_path) {
        // Verificar si otra ocurrencia recurrente comparte la misma ruta antes de borrar de storage
        const { count } = await supabase
            .from("reminder_attachments")
            .select("id", { count: "exact", head: true })
            .eq("storage_path", attachment.storage_path);

        if (!count || count === 0) {
            await supabase.storage
                .from(REMINDER_ATTACHMENTS_BUCKET)
                .remove([attachment.storage_path])
                .catch(err => console.warn("Aviso eliminando archivo de storage:", err));
        }
    }
}

export async function fetchReminderAttachments(reminderId: string): Promise<ReminderAttachment[]> {
    const { data, error } = await supabase
        .from("reminder_attachments")
        .select("*")
        .eq("reminder_id", reminderId)
        .order("created_at", { ascending: true });

    if (error) {
        console.warn("Aviso cargando adjuntos del pendiente:", error);
        return [];
    }
    return (data || []) as ReminderAttachment[];
}

export async function fetchAttachmentsByReminderIds(
    reminderIds: string[]
): Promise<Record<string, ReminderAttachment[]>> {
    const map: Record<string, ReminderAttachment[]> = {};
    if (!reminderIds || reminderIds.length === 0) return map;

    const { data, error } = await supabase
        .from("reminder_attachments")
        .select("*")
        .in("reminder_id", reminderIds)
        .order("created_at", { ascending: true });

    if (error) {
        console.warn("Aviso cargando adjuntos de pendientes:", error);
        return map;
    }

    (data || []).forEach((row: any) => {
        const rid = row.reminder_id;
        if (!map[rid]) map[rid] = [];
        map[rid].push(row as ReminderAttachment);
    });

    return map;
}

export async function downloadAttachment(url: string, fileName: string): Promise<void> {
    try {
        const resp = await fetch(url);
        if (!resp.ok) throw new Error("No se pudo descargar");
        const blob = await resp.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = fileName || "archivo";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    } catch {
        window.open(url, "_blank", "noopener,noreferrer");
    }
}
