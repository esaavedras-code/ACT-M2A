"use client";

import { useState } from "react";
import { X, Mail, Upload, Check } from "lucide-react";
import { buildEmailAttachmentFile, EMAIL_ACCEPT, EmailMeta } from "@/lib/reminderAttachments";

type Props = {
    isOpen: boolean;
    onClose: () => void;
    onAttachEmailFile: (file: File, emailMeta?: EmailMeta | null) => void;
};

export default function EmailAttachModal({ isOpen, onClose, onAttachEmailFile }: Props) {
    const [tab, setTab] = useState<"paste" | "file">("paste");
    const [subject, setSubject] = useState("");
    const [from, setFrom] = useState("");
    const [to, setTo] = useState("");
    const [date, setDate] = useState(() => new Date().toISOString().slice(0, 16));
    const [body, setBody] = useState("");

    if (!isOpen) return null;

    const resetAndClose = () => {
        setSubject("");
        setFrom("");
        setTo("");
        setBody("");
        setDate(new Date().toISOString().slice(0, 16));
        setTab("paste");
        onClose();
    };

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files || []);
        files.forEach(file => onAttachEmailFile(file, null));
        e.target.value = "";
        if (files.length > 0) resetAndClose();
    };

    const handleSavePastedEmail = () => {
        if (!subject.trim() && !body.trim()) {
            alert("Ingresa al menos el asunto o el contenido del correo.");
            return;
        }
        const formattedDate = date ? new Date(date).toLocaleString("es-PR") : new Date().toLocaleString("es-PR");
        const { file, emailMeta } = buildEmailAttachmentFile({
            subject: subject.trim() || "Correo adjunto",
            from: from.trim(),
            to: to.trim(),
            date: formattedDate,
            body: body.trim(),
        });
        onAttachEmailFile(file, emailMeta);
        resetAndClose();
    };

    return (
        <div className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
                {/* Header */}
                <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                    <div className="flex items-center gap-2">
                        <Mail size={18} className="text-indigo-600 dark:text-indigo-400" />
                        <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 uppercase tracking-wide">
                            Adjuntar Email
                        </h3>
                    </div>
                    <button
                        type="button"
                        onClick={resetAndClose}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Tabs */}
                <div className="flex border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
                    <button
                        type="button"
                        onClick={() => setTab("paste")}
                        className={`flex-1 py-2.5 text-xs font-bold border-b-2 transition-colors ${
                            tab === "paste"
                                ? "border-indigo-600 text-indigo-600 dark:text-indigo-400 bg-white dark:bg-slate-900"
                                : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                        }`}
                    >
                        Pegar correo
                    </button>
                    <button
                        type="button"
                        onClick={() => setTab("file")}
                        className={`flex-1 py-2.5 text-xs font-bold border-b-2 transition-colors ${
                            tab === "file"
                                ? "border-indigo-600 text-indigo-600 dark:text-indigo-400 bg-white dark:bg-slate-900"
                                : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                        }`}
                    >
                        Subir archivo (.eml / .msg)
                    </button>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-5">
                    {tab === "paste" ? (
                        <div className="space-y-3">
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                                    Asunto
                                </label>
                                <input
                                    type="text"
                                    placeholder="Ej. Confirmación de entrega de planos"
                                    value={subject}
                                    onChange={e => setSubject(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500"
                                />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                                        De (Remitente)
                                    </label>
                                    <input
                                        type="text"
                                        placeholder="nombre@empresa.com"
                                        value={from}
                                        onChange={e => setFrom(e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                                        Para (Destinatario)
                                    </label>
                                    <input
                                        type="text"
                                        placeholder="destino@empresa.com"
                                        value={to}
                                        onChange={e => setTo(e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500"
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                                    Fecha del correo
                                </label>
                                <input
                                    type="datetime-local"
                                    value={date}
                                    onChange={e => setDate(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                                    Contenido del email
                                </label>
                                <textarea
                                    rows={7}
                                    placeholder="Pega aquí el texto del correo electrónico..."
                                    value={body}
                                    onChange={e => setBody(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500 resize-y"
                                />
                            </div>
                            <p className="text-[11px] text-slate-400">
                                Se guardará como un archivo <span className="font-mono font-semibold">.eml</span> legible directamente desde este pendiente.
                            </p>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <label className="flex flex-col items-center justify-center gap-2 cursor-pointer border-2 border-dashed border-indigo-300 dark:border-indigo-700 bg-indigo-50/40 dark:bg-indigo-950/20 rounded-2xl p-10 text-center hover:border-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors">
                                <Upload size={28} className="text-indigo-500" />
                                <span className="text-sm font-bold text-slate-700 dark:text-slate-200">
                                    Haz clic para seleccionar uno o varios correos
                                </span>
                                <span className="text-xs text-slate-500 dark:text-slate-400">
                                    Formatos soportados: .eml, .msg (Outlook), .mbox, .oft
                                </span>
                                <input
                                    type="file"
                                    multiple
                                    accept={EMAIL_ACCEPT}
                                    onChange={handleFileChange}
                                    className="hidden"
                                />
                            </label>
                            <p className="text-[11px] text-slate-400 text-center">
                                Consejo: desde Outlook puedes arrastrar un email a tu escritorio para generar un archivo .msg o .eml y luego adjuntarlo aquí.
                            </p>
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                    <button
                        type="button"
                        onClick={resetAndClose}
                        className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                        Cancelar
                    </button>
                    {tab === "paste" && (
                        <button
                            type="button"
                            onClick={handleSavePastedEmail}
                            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors"
                        >
                            <Check size={14} />
                            Adjuntar Email
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
