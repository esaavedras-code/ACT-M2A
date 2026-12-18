"use client";

import { useEffect, useState } from "react";
import { X, Download, ExternalLink, FileText, Mail, Image as ImageIcon, Loader2, Paperclip } from "lucide-react";
import {
    ReminderAttachment,
    EmailMeta,
    isPreviewableImage,
    isPreviewablePdf,
    isEmlFile,
    isTextFile,
    parseEmlContent,
    formatFileSize,
    downloadAttachment,
    getAttachmentTypeLabel,
} from "@/lib/reminderAttachments";

type Props = {
    attachment: ReminderAttachment | null;
    onClose: () => void;
};

export default function AttachmentPreviewModal({ attachment, onClose }: Props) {
    const [loadingText, setLoadingText] = useState(false);
    const [emailMeta, setEmailMeta] = useState<EmailMeta | null>(null);
    const [plainText, setPlainText] = useState<string | null>(null);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    useEffect(() => {
        if (!attachment) return;
        setErrorMsg(null);
        setPlainText(null);
        setEmailMeta(attachment.email_meta || null);

        const isEml = isEmlFile(attachment.file_name, attachment.mime_type);
        const isTxt = !isEml && isTextFile(attachment.file_name, attachment.mime_type);

        if (isEml && (!attachment.email_meta || !attachment.email_meta.body)) {
            setLoadingText(true);
            fetch(attachment.file_url)
                .then(r => {
                    if (!r.ok) throw new Error("No se pudo leer el correo");
                    return r.text();
                })
                .then(txt => setEmailMeta(parseEmlContent(txt)))
                .catch(() => setErrorMsg("No se pudo cargar la vista previa de este correo. Puedes descargarlo para abrirlo."))
                .finally(() => setLoadingText(false));
        } else if (isTxt) {
            setLoadingText(true);
            fetch(attachment.file_url)
                .then(r => {
                    if (!r.ok) throw new Error("No se pudo leer el archivo");
                    return r.text();
                })
                .then(txt => setPlainText(txt))
                .catch(() => setErrorMsg("No se pudo cargar la vista previa de este archivo."))
                .finally(() => setLoadingText(false));
        }
    }, [attachment]);

    if (!attachment) return null;

    const showImage = isPreviewableImage(attachment.file_name, attachment.mime_type);
    const showPdf = !showImage && isPreviewablePdf(attachment.file_name, attachment.mime_type);
    const showEmail = !showImage && !showPdf && (attachment.attachment_type === "email" && (Boolean(emailMeta) || isEmlFile(attachment.file_name, attachment.mime_type)));
    const showText = !showImage && !showPdf && !showEmail && plainText !== null;

    const HeaderIcon = attachment.attachment_type === "drawing"
        ? ImageIcon
        : attachment.attachment_type === "email"
            ? Mail
            : FileText;

    return (
        <div
            className="fixed inset-0 z-[10060] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
            onClick={onClose}
        >
            <div
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
                onClick={e => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <HeaderIcon size={18} className="text-blue-600 dark:text-blue-400 shrink-0" />
                        <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                                {attachment.file_name}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {getAttachmentTypeLabel(attachment.attachment_type)}
                                {attachment.file_size ? ` • ${formatFileSize(attachment.file_size)}` : ""}
                                {attachment.uploaded_by ? ` • Subido por ${attachment.uploaded_by}` : ""}
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                        <button
                            type="button"
                            onClick={() => downloadAttachment(attachment.file_url, attachment.file_name)}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors"
                        >
                            <Download size={13} />
                            Descargar
                        </button>
                        <a
                            href={attachment.file_url}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
                            title="Abrir en nueva pestaña"
                        >
                            <ExternalLink size={15} />
                        </a>
                        <button
                            type="button"
                            onClick={onClose}
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
                            title="Cerrar"
                        >
                            <X size={18} />
                        </button>
                    </div>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-auto p-5 bg-slate-100 dark:bg-slate-950 flex flex-col items-center justify-center min-h-[260px]">
                    {loadingText ? (
                        <div className="flex items-center gap-2 text-slate-500 text-sm">
                            <Loader2 size={18} className="animate-spin" />
                            Cargando vista previa...
                        </div>
                    ) : showImage ? (
                        <img
                            src={attachment.file_url}
                            alt={attachment.file_name}
                            className="max-w-full max-h-[70vh] object-contain rounded-xl shadow-md bg-white"
                        />
                    ) : showPdf ? (
                        <iframe
                            src={attachment.file_url}
                            title={attachment.file_name}
                            className="w-full h-[70vh] rounded-xl border border-slate-300 dark:border-slate-700 bg-white"
                        />
                    ) : showEmail && emailMeta ? (
                        <div className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden self-start mx-auto">
                            <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-1.5 bg-indigo-50/50 dark:bg-indigo-950/20">
                                <h4 className="text-base font-black text-slate-900 dark:text-slate-100">
                                    {emailMeta.subject || attachment.file_name}
                                </h4>
                                {emailMeta.from && (
                                    <p className="text-xs text-slate-600 dark:text-slate-300">
                                        <span className="font-bold">De:</span> {emailMeta.from}
                                    </p>
                                )}
                                {emailMeta.to && (
                                    <p className="text-xs text-slate-600 dark:text-slate-300">
                                        <span className="font-bold">Para:</span> {emailMeta.to}
                                    </p>
                                )}
                                {emailMeta.date && (
                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                        <span className="font-bold">Fecha:</span> {emailMeta.date}
                                    </p>
                                )}
                            </div>
                            <div className="p-4">
                                <pre className="whitespace-pre-wrap break-words font-sans text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                                    {emailMeta.body || "(Sin contenido de texto)"}
                                </pre>
                            </div>
                        </div>
                    ) : showText ? (
                        <pre className="w-full bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 overflow-auto max-h-[65vh] whitespace-pre-wrap break-words self-start">
                            {plainText}
                        </pre>
                    ) : (
                        <div className="text-center space-y-3 py-8">
                            <div className="w-16 h-16 rounded-2xl bg-slate-200 dark:bg-slate-800 flex items-center justify-center mx-auto text-slate-500">
                                <Paperclip size={28} />
                            </div>
                            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                                {errorMsg || "Vista previa no disponible para este tipo de archivo."}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                                Descarga el archivo para abrirlo con su aplicación correspondiente (por ejemplo, Outlook para .msg o AutoCAD para .dwg/.dxf).
                            </p>
                            <button
                                type="button"
                                onClick={() => downloadAttachment(attachment.file_url, attachment.file_name)}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors"
                            >
                                <Download size={14} />
                                Descargar {attachment.file_name}
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
