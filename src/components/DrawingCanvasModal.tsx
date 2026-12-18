"use client";

import { useEffect, useRef, useState } from "react";
import { X, Eraser, Undo2, Trash2, Upload, Check, Pencil } from "lucide-react";
import { sanitizeFileName } from "@/lib/reminderAttachments";

type Props = {
    isOpen: boolean;
    onClose: () => void;
    onAttach: (file: File) => void;
};

const COLORS = [
    { label: "Negro", value: "#0f172a" },
    { label: "Azul", value: "#2563eb" },
    { label: "Rojo", value: "#dc2626" },
    { label: "Verde", value: "#16a34a" },
    { label: "Naranja", value: "#ea580c" },
    { label: "Amarillo", value: "#eab308" },
];

const WIDTHS = [
    { label: "Fino", value: 2 },
    { label: "Medio", value: 4 },
    { label: "Grueso", value: 8 },
];

const CANVAS_W = 1000;
const CANVAS_H = 600;

export default function DrawingCanvasModal({ isOpen, onClose, onAttach }: Props) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const isDrawingRef = useRef(false);
    const lastPointRef = useRef<{ x: number; y: number } | null>(null);
    const historyRef = useRef<string[]>([]);

    const [color, setColor] = useState("#0f172a");
    const [lineWidth, setLineWidth] = useState(4);
    const [isEraser, setIsEraser] = useState(false);
    const [title, setTitle] = useState("");
    const [hasInk, setHasInk] = useState(false);
    const [canUndo, setCanUndo] = useState(false);

    const initWhiteCanvas = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        historyRef.current = [];
        setCanUndo(false);
        setHasInk(false);
    };

    useEffect(() => {
        if (isOpen) {
            setTitle("");
            setIsEraser(false);
            setColor("#0f172a");
            setLineWidth(4);
            setTimeout(() => initWhiteCanvas(), 0);
        }
    }, [isOpen]);

    if (!isOpen) return null;

    const pushHistory = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        historyRef.current.push(canvas.toDataURL("image/png"));
        if (historyRef.current.length > 20) historyRef.current.shift();
        setCanUndo(true);
    };

    const handleUndo = () => {
        const canvas = canvasRef.current;
        if (!canvas || historyRef.current.length === 0) return;
        const prev = historyRef.current.pop();
        setCanUndo(historyRef.current.length > 0);
        if (!prev) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const img = new Image();
        img.onload = () => {
            ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
            ctx.drawImage(img, 0, 0, CANVAS_W, CANVAS_H);
        };
        img.src = prev;
    };

    const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current;
        if (!canvas) return { x: 0, y: 0 };
        const rect = canvas.getBoundingClientRect();
        return {
            x: (e.clientX - rect.left) * (CANVAS_W / rect.width),
            y: (e.clientY - rect.top) * (CANVAS_H / rect.height),
        };
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        pushHistory();
        isDrawingRef.current = true;
        const pt = getCanvasPoint(e);
        lastPointRef.current = pt;

        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.fillStyle = isEraser ? "#ffffff" : color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, (isEraser ? lineWidth * 3 : lineWidth) / 2, 0, Math.PI * 2);
        ctx.fill();
        setHasInk(true);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!isDrawingRef.current) return;
        const canvas = canvasRef.current;
        if (!canvas || !lastPointRef.current) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const pt = getCanvasPoint(e);
        ctx.strokeStyle = isEraser ? "#ffffff" : color;
        ctx.lineWidth = isEraser ? lineWidth * 3 : lineWidth;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
        ctx.lineTo(pt.x, pt.y);
        ctx.stroke();
        lastPointRef.current = pt;
    };

    const handlePointerUp = () => {
        isDrawingRef.current = false;
        lastPointRef.current = null;
    };

    const handleLoadBackground = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file || !canvasRef.current) return;
        const reader = new FileReader();
        reader.onload = () => {
            const img = new Image();
            img.onload = () => {
                const canvas = canvasRef.current;
                if (!canvas) return;
                const ctx = canvas.getContext("2d");
                if (!ctx) return;
                pushHistory();
                ctx.fillStyle = "#ffffff";
                ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
                const scale = Math.min(CANVAS_W / img.width, CANVAS_H / img.height);
                const drawW = img.width * scale;
                const drawH = img.height * scale;
                const offsetX = (CANVAS_W - drawW) / 2;
                const offsetY = (CANVAS_H - drawH) / 2;
                ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
                setHasInk(true);
            };
            if (typeof reader.result === "string") img.src = reader.result;
        };
        reader.readAsDataURL(file);
        e.target.value = "";
    };

    const handleConfirm = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        if (!hasInk) {
            alert("Por favor, realice un dibujo o cargue una imagen antes de adjuntar.");
            return;
        }
        canvas.toBlob(blob => {
            if (!blob) return;
            const dateStr = new Date().toISOString().slice(0, 10);
            const rawName = title.trim() || `dibujo_${dateStr}`;
            const safe = sanitizeFileName(rawName).replace(/\.(png|jpg|jpeg)$/i, "");
            const file = new File([blob], `${safe}.png`, { type: "image/png" });
            onAttach(file);
            onClose();
        }, "image/png");
    };

    return (
        <div className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
                {/* Header */}
                <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                    <div className="flex items-center gap-2">
                        <Pencil size={18} className="text-emerald-600 dark:text-emerald-400" />
                        <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 uppercase tracking-wide">
                            Hacer Dibujo / Croquis
                        </h3>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Toolbar */}
                <div className="flex flex-wrap items-center gap-3 px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                    <input
                        type="text"
                        placeholder="Nombre del dibujo (opcional)..."
                        value={title}
                        onChange={e => setTitle(e.target.value)}
                        className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-emerald-500 w-52"
                    />

                    {/* Colores */}
                    <div className="flex items-center gap-1.5">
                        {COLORS.map(c => (
                            <button
                                key={c.value}
                                type="button"
                                title={c.label}
                                onClick={() => { setColor(c.value); setIsEraser(false); }}
                                className={`w-6 h-6 rounded-full border-2 transition-transform ${
                                    !isEraser && color === c.value
                                        ? "border-emerald-500 scale-110 ring-2 ring-emerald-200 dark:ring-emerald-900"
                                        : "border-slate-300 dark:border-slate-600"
                                }`}
                                style={{ backgroundColor: c.value }}
                            />
                        ))}
                    </div>

                    {/* Grosor */}
                    <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg">
                        {WIDTHS.map(w => (
                            <button
                                key={w.value}
                                type="button"
                                onClick={() => setLineWidth(w.value)}
                                className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                                    lineWidth === w.value
                                        ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm"
                                        : "text-slate-500 dark:text-slate-400"
                                }`}
                            >
                                {w.label}
                            </button>
                        ))}
                    </div>

                    {/* Herramientas */}
                    <div className="flex items-center gap-1.5 ml-auto">
                        <label className="cursor-pointer flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                            <Upload size={13} />
                            Fondo
                            <input type="file" accept="image/*" className="hidden" onChange={handleLoadBackground} />
                        </label>
                        <button
                            type="button"
                            onClick={() => setIsEraser(prev => !prev)}
                            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                                isEraser
                                    ? "bg-amber-100 border-amber-400 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
                                    : "border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            }`}
                            title="Borrador"
                        >
                            <Eraser size={13} />
                            Borrar
                        </button>
                        <button
                            type="button"
                            onClick={handleUndo}
                            disabled={!canUndo}
                            className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
                            title="Deshacer"
                        >
                            <Undo2 size={14} />
                        </button>
                        <button
                            type="button"
                            onClick={() => { pushHistory(); initWhiteCanvas(); }}
                            className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                            title="Limpiar todo"
                        >
                            <Trash2 size={14} />
                        </button>
                    </div>
                </div>

                {/* Canvas */}
                <div className="flex-1 overflow-auto bg-slate-200 dark:bg-slate-950 p-4 flex items-center justify-center">
                    <canvas
                        ref={canvasRef}
                        width={CANVAS_W}
                        height={CANVAS_H}
                        onPointerDown={handlePointerDown}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        onPointerCancel={handlePointerUp}
                        onPointerLeave={handlePointerUp}
                        className="w-full max-w-[900px] aspect-[5/3] bg-white rounded-xl shadow-md border border-slate-300 dark:border-slate-700 touch-none cursor-crosshair"
                    />
                </div>

                {/* Footer */}
                <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                        Cancelar
                    </button>
                    <button
                        type="button"
                        onClick={handleConfirm}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                    >
                        <Check size={14} />
                        Adjuntar Dibujo
                    </button>
                </div>
            </div>
        </div>
    );
}
