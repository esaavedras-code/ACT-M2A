"use client";

import { useState, useRef } from "react";
import {
    X,
    FileSpreadsheet,
    Upload,
    AlertCircle,
    CheckCircle2,
    Loader2,
    Download,
    FileText,
    ShieldCheck,
} from "lucide-react";
import type { GenerateAct117AAutoResult } from "@/lib/generateAct117AAuto";
import { downloadBlob } from "@/lib/reportLogic";

interface Act117AAutoModalProps {
    isOpen: boolean;
    onClose: () => void;
    projectId: string | null;
}

export default function Act117AAutoModal({ isOpen, onClose, projectId }: Act117AAutoModalProps) {
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [certNumber, setCertNumber] = useState<string>("");
    const [processing, setProcessing] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [result, setResult] = useState<GenerateAct117AAutoResult | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    if (!isOpen) return null;

    const handleFileSelect = (file: File | null) => {
        setErrorMsg(null);
        setResult(null);

        if (!file) {
            setSelectedFile(null);
            return;
        }

        const lower = file.name.toLowerCase();
        if (!lower.endsWith(".xlsx") && !lower.endsWith(".xls")) {
            setSelectedFile(null);
            setErrorMsg("El archivo seleccionado no es válido. Solo se admiten archivos Excel (.xlsx o .xls).");
            return;
        }

        setSelectedFile(file);
    };

    const handleProcess = async () => {
        setErrorMsg(null);

        const missing: string[] = [];
        if (!selectedFile) {
            missing.push("Seleccionar un archivo Excel válido (.xlsx o .xls)");
        }
        if (!certNumber.trim()) {
            missing.push("Introducir el número de certificación");
        }

        if (missing.length > 0) {
            setErrorMsg(`Falta información indispensable: ${missing.join(" y ")}.`);
            return;
        }

        setProcessing(true);
        setResult(null);
        try {
            const { generateAct117AAuto } = await import("@/lib/generateAct117AAuto");
            const res = await generateAct117AAuto({
                file: selectedFile!,
                certNumber: certNumber.trim(),
                projectId: projectId || undefined,
                generatePdf: true,
            });
            setResult(res);
        } catch (err: any) {
            setErrorMsg(err?.message || "Ocurrió un error al procesar el archivo Excel.");
        } finally {
            setProcessing(false);
        }
    };

    const handleDownloadExcel = () => {
        if (!result) return;
        downloadBlob(result.excelBlob, result.excelFileName);
    };

    const handleDownloadPdf = () => {
        if (!result?.pdfBlob) return;
        downloadBlob(result.pdfBlob, result.pdfFileName);
    };

    const handleResetAndClose = () => {
        setErrorMsg(null);
        onClose();
    };

    return (
        <div
            className="fixed inset-0 bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-md z-[120] flex items-center justify-center p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="act117a-auto-modal-title"
        >
            <div className="bg-white dark:bg-slate-900 rounded-[28px] shadow-2xl w-full max-w-2xl my-8 border border-slate-200 dark:border-slate-800 overflow-hidden animate-in zoom-in-95 duration-200">
                {/* Cabecera del Modal */}
                <div className="flex items-center justify-between px-6 py-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                    <div className="flex items-center gap-3">
                        <div className="p-2.5 rounded-xl bg-emerald-600 text-white shadow-sm">
                            <FileSpreadsheet size={20} />
                        </div>
                        <div>
                            <h2
                                id="act117a-auto-modal-title"
                                className="text-base font-black text-slate-900 dark:text-white uppercase tracking-wider"
                            >
                                Generar ACT-117A desde Excel
                            </h2>
                            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                Generación automática de formularios ACT-117A en formato oficial
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={handleResetAndClose}
                        className="p-2 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        aria-label="Cerrar ventana"
                    >
                        <X size={20} />
                    </button>
                </div>

                {/* Cuerpo del Modal */}
                <div className="p-6 space-y-5">
                    {/* Selección de archivo Excel + Número de Certificación */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="sm:col-span-2 space-y-1.5">
                            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 ml-1">
                                Archivo Excel (.xlsx o .xls) *
                            </label>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept=".xlsx,.xls"
                                className="hidden"
                                onChange={(e) => handleFileSelect(e.target.files?.[0] || null)}
                            />
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-bold transition-all text-left cursor-pointer ${
                                    selectedFile
                                        ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200"
                                        : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-emerald-500"
                                }`}
                            >
                                <span className="truncate">
                                    {selectedFile ? selectedFile.name : "Seleccionar archivo Excel (.xlsx / .xls)..."}
                                </span>
                                <Upload size={16} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                            </button>
                            {selectedFile && (
                                <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 ml-1 truncate">
                                    Archivo seleccionado: {selectedFile.name}
                                </p>
                            )}
                        </div>

                        <div className="space-y-1.5">
                            <label
                                htmlFor="act117a-auto-cert-input"
                                className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 ml-1"
                            >
                                Número de Certificación *
                            </label>
                            <input
                                id="act117a-auto-cert-input"
                                type="text"
                                placeholder="Ej. 17"
                                value={certNumber}
                                onChange={(e) => {
                                    setCertNumber(e.target.value);
                                    setErrorMsg(null);
                                }}
                                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 transition-all text-slate-900 dark:text-white"
                            />
                        </div>
                    </div>

                    {/* Botón Procesar y generar ACT-117A */}
                    <button
                        type="button"
                        disabled={processing}
                        onClick={handleProcess}
                        className="w-full flex items-center justify-center gap-2 py-3.5 px-5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 text-white rounded-xl font-black text-xs uppercase tracking-wider transition-all shadow-md shadow-emerald-600/20 active:scale-[0.99] cursor-pointer"
                    >
                        {processing ? (
                            <>
                                <Loader2 size={16} className="animate-spin" />
                                Procesando y validando formularios...
                            </>
                        ) : (
                            <>
                                <FileSpreadsheet size={16} />
                                Procesar y generar ACT-117A
                            </>
                        )}
                    </button>

                    {/* Mensaje de error detallado */}
                    {errorMsg && (
                        <div className="flex items-start gap-2.5 p-3.5 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl text-xs font-bold text-red-700 dark:text-red-300">
                            <AlertCircle size={16} className="shrink-0 mt-0.5" />
                            <span>{errorMsg}</span>
                        </div>
                    )}

                    {/* Resumen del Procesamiento (Punto 11) */}
                    {result && (
                        <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-emerald-200 dark:border-emerald-800 p-5 space-y-4">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                                    <CheckCircle2 size={18} />
                                    <h3 className="text-xs font-black uppercase tracking-wider">
                                        Resumen del Procesamiento
                                    </h3>
                                </div>
                                <span className="px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 text-[10px] font-black uppercase tracking-wider">
                                    Estado: {result.summary.status}
                                </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                                <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                                    <p className="text-[10px] font-bold uppercase text-slate-400">Número de Certificación</p>
                                    <p className="font-black text-slate-900 dark:text-white mt-0.5">
                                        {result.summary.certNumber} (Cert. Date: {result.summary.certDate})
                                    </p>
                                </div>
                                <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                                    <p className="text-[10px] font-bold uppercase text-slate-400">Suma Total de los Amount</p>
                                    <p className="font-black text-emerald-700 dark:text-emerald-400 mt-0.5">
                                        {result.summary.totalAmount.toLocaleString("en-US", {
                                            style: "currency",
                                            currency: "USD",
                                        })}
                                    </p>
                                </div>
                                <div className="sm:col-span-2 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                                    <p className="text-[10px] font-bold uppercase text-slate-400">Nombre del Proyecto</p>
                                    <p className="font-bold text-slate-800 dark:text-slate-100 mt-0.5 break-words">
                                        {result.summary.projectName || "No especificado"}
                                    </p>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                                    <p className="text-lg font-black text-slate-900 dark:text-white">
                                        {result.summary.itemsFound}
                                    </p>
                                    <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase">
                                        Items Encontrados
                                    </p>
                                </div>
                                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                                    <p className="text-lg font-black text-emerald-600 dark:text-emerald-400">
                                        {result.summary.itemsProcessed}
                                    </p>
                                    <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase">
                                        Items Procesados
                                    </p>
                                </div>
                                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                                    <p className="text-lg font-black text-amber-600 dark:text-amber-400">
                                        {result.summary.itemsOmittedZero}
                                    </p>
                                    <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase">
                                        Omitidos (Total 0)
                                    </p>
                                </div>
                                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                                    <p className="text-lg font-black text-blue-600 dark:text-blue-400">
                                        {result.summary.totalSheets}
                                    </p>
                                    <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase">
                                        Hojas ACT-117A
                                    </p>
                                </div>
                            </div>

                            {/* Validaciones automáticas aprobadas */}
                            <div className="p-3 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700">
                                <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-2">
                                    <ShieldCheck size={14} className="text-emerald-600 dark:text-emerald-400" />
                                    Validaciones Automáticas ({result.summary.validations.filter(v => v.passed).length}/{result.summary.validations.length} aprobadas)
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[10px] text-slate-600 dark:text-slate-300">
                                    {result.summary.validations.map(v => (
                                        <div key={v.id} className="flex items-center gap-1.5">
                                            <CheckCircle2 size={12} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                                            <span className="truncate">{v.label}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Botones de Descarga */}
                            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                                <button
                                    type="button"
                                    onClick={handleDownloadExcel}
                                    className="flex-1 flex items-center justify-center gap-2 py-3 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-xs uppercase tracking-wider transition-all shadow-md shadow-emerald-600/20 active:scale-[0.98] cursor-pointer"
                                >
                                    <Download size={16} />
                                    Descargar ACT-117A
                                </button>
                                {result.pdfBlob && (
                                    <button
                                        type="button"
                                        onClick={handleDownloadPdf}
                                        className="flex-1 flex items-center justify-center gap-2 py-3 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-black text-xs uppercase tracking-wider transition-all shadow-md shadow-blue-600/20 active:scale-[0.98] cursor-pointer"
                                    >
                                        <FileText size={16} />
                                        Descargar PDF
                                    </button>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
