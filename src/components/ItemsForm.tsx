"use client";

import React, { useEffect, useState, forwardRef, useImperativeHandle } from "react";
import { supabase } from "@/lib/supabase";
import { Save, ListChecks, Plus, Trash2, Info, PlusSquare, FileText, Printer, Search, Package, Factory, ExternalLink, Loader2 } from "lucide-react";
import FloatingFormActions from "./FloatingFormActions";
import { formatCurrency, formatNumber, roundedAmt, sortItemsNaturally, compareItemsByColumn, computeMosBalancesByItem, normalizeItemNumKey, stripLeadingZeros, type SortDirection } from "@/lib/utils";
import type { FormRef } from "./ProjectForm";
import mfgItemsData from "@/lib/mfgItems.json";

import specsData from "@/data/specifications.json";
// import { parsePdfClient, pdfToImages } from "@/lib/pdfClientParser"; // Eliminado por solicitud del usuario

const FUND_SOURCES = ["FHWA:100%", "FHWA:80.25", "ACT:100%"];

interface SpecInfo {
    unit: string;
    description: string;
}

const specs = specsData as Record<string, SpecInfo>;

const ItemsForm = forwardRef<FormRef, { projectId?: string, numAct?: string, onDirty?: () => void, onSaved?: () => void, readOnly?: boolean, onlyOriginals?: boolean }>(function ItemsForm({ projectId, numAct, onDirty, onSaved, readOnly = false, onlyOriginals = false }, ref) {
    const [items, setItems] = useState<any[]>([]);
    const [chos, setChos] = useState<any[]>([]);
    const [certs, setCerts] = useState<any[]>([]);
    const [mfgCerts, setMfgCerts] = useState<any[]>([]);
    const [mfgDocs, setMfgDocs] = useState<any[]>([]);
    const [openingDocPath, setOpeningDocPath] = useState<string | null>(null);
    const [project, setProject] = useState<any>(null);
    const [priceSuggestions, setPriceSuggestions] = useState<Record<string, number[]>>({});
    const [expandedItem, setExpandedItem] = useState<number | null>(null);
    const [loading, setLoading] = useState(false);
    const [searchTerm, setSearchTerm] = useState("");
    const [sortConfig, setSortConfig] = useState<{ key: string; direction: SortDirection }>({ key: 'item_num', direction: 'asc' });

    const mosBalancesByItem = React.useMemo(
        () => computeMosBalancesByItem(certs, items),
        [certs, items]
    );

    const handleSort = (key: string) => {
        setSortConfig(prev => {
            if (prev.key === key) {
                return { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
            }
            return { key, direction: 'asc' };
        });
    };

    useEffect(() => {
        if (projectId) {
            fetchProject();
            fetchItems();
            fetchCHOs();
            fetchCerts();
            fetchMfgCerts();
            fetchMfgDocs();
            fetchPriceHistory();

            // Sincronización en tiempo real
            const channel = supabase
                .channel(`items-form-${projectId}`)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'contract_items', filter: `project_id=eq.${projectId}` }, () => fetchItems())
                .on('postgres_changes', { event: '*', schema: 'public', table: 'chos', filter: `project_id=eq.${projectId}` }, () => fetchCHOs())
                .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_certifications', filter: `project_id=eq.${projectId}` }, () => fetchCerts())
                .on('postgres_changes', { event: '*', schema: 'public', table: 'manufacturing_certificates', filter: `project_id=eq.${projectId}` }, () => fetchMfgCerts())
                .on('postgres_changes', { event: '*', schema: 'public', table: 'project_documents', filter: `project_id=eq.${projectId}` }, () => fetchMfgDocs())
                .subscribe();

            return () => {
                supabase.removeChannel(channel);
            };
        } else {
            setItems([{ item_num: "", specification: "", description: "", additional_description: "", quantity: 0, unit: "", unit_price: 0, fund_source: FUND_SOURCES[0], requires_mfg_cert: false, mfg_cert_qty: 1, mfg_cert_description: "" }]);
        }
    }, [projectId]);

    const fetchPriceHistory = async () => {
        const { data } = await supabase.from("contract_items").select("specification, unit_price");
        if (data) {
            const suggestions: Record<string, number[]> = {};
            data.forEach(item => {
                if (!item.specification) return;
                const spec = item.specification.trim();
                if (!suggestions[spec]) suggestions[spec] = [];
                if (!suggestions[spec].includes(item.unit_price)) {
                    suggestions[spec].push(item.unit_price);
                }
            });
            setPriceSuggestions(suggestions);
        }
    };

    const fetchItems = async () => {
        const { data } = await supabase.from("contract_items").select("*").eq("project_id", projectId).order('item_num', { ascending: true });
        if (data && data.length > 0) setItems(sortItemsNaturally(data));
        else setItems([{ item_num: "", specification: "", description: "", additional_description: "", quantity: 0, unit: "", unit_price: 0, fund_source: FUND_SOURCES[0], requires_mfg_cert: false, mfg_cert_qty: 1, mfg_cert_description: "" }]);
    };

    const fetchCHOs = async () => {
        const { data } = await supabase.from("chos").select("*").eq("project_id", projectId);
        if (data) setChos(data);
    };

    const fetchProject = async () => {
        const { data } = await supabase.from("projects").select("*").eq("id", projectId).single();
        if (data) setProject(data);
    };

    const fetchCerts = async () => {
        const { data } = await supabase.from("payment_certifications").select("*").eq("project_id", projectId).order('cert_num', { ascending: true });
        if (data) setCerts(data);
    };

    const fetchMfgCerts = async () => {
        const { data } = await supabase
            .from("manufacturing_certificates")
            .select("*")
            .eq("project_id", projectId)
            .order('cert_date', { ascending: true });
        if (data) setMfgCerts(data);
    };

    const fetchMfgDocs = async () => {
        const { data } = await supabase
            .from("project_documents")
            .select("id, file_name, storage_path, doc_type, section, uploaded_at")
            .eq("project_id", projectId)
            .or("doc_type.eq.mfg,section.eq.mfg");
        if (data) setMfgDocs(data);
    };

    const getMfgDocsForItem = (itemNum: string) => {
        const itNum = stripLeadingZeros(itemNum);
        if (!itNum) return [];
        return mfgDocs.filter((d) => {
            const name = d.file_name || "";
            const m = name.match(/Item\s+([\d,\s]+)\s+AC-/i);
            if (m) {
                const nums = m[1].split(',').map((n: string) => stripLeadingZeros(n.trim()));
                return nums.includes(itNum);
            }
            return (
                name.includes(`Item ${itNum} `) ||
                name.includes(`Item ${itNum}.`) ||
                name.includes(`Item ${itNum}_`)
            );
        });
    };

    const openMfgDoc = async (storagePath: string) => {
        if (!storagePath) return;
        setOpeningDocPath(storagePath);
        try {
            const { data, error } = await supabase.storage
                .from("project-documents")
                .createSignedUrl(storagePath, 3600);
            if (error || !data?.signedUrl) throw error || new Error("No se pudo generar el enlace");
            window.open(data.signedUrl, "_blank", "noopener,noreferrer");
        } catch (err) {
            console.error("Error abriendo certificado de manufactura:", err);
            alert("No se pudo abrir el archivo del certificado de manufactura.");
        } finally {
            setOpeningDocPath(null);
        }
    };

    const getCHOQty = (itemNum: string, onlyApproved: boolean = false) => {
        let total = 0;
        chos.forEach(cho => {
            if (onlyApproved && cho.doc_status !== 'Aprobado') return;
            const items = Array.isArray(cho.items) ? cho.items : [];
            items.forEach((it: any) => {
                if (it.item_num === itemNum) {
                    total += (parseFloat(it.quantity) || 0);
                }
            });
        });
        return total;
    };

    const addItem = () => {
        // Find the highest item number currently in the list and suggest next
        const maxNum = items.reduce((max, item) => {
            const num = parseInt(item.item_num);
            return isNaN(num) ? max : Math.max(max, num);
        }, 0);
        const nextNum = (maxNum + 1).toString().padStart(3, '0');
        setItems([...items, { item_num: nextNum, specification: "", description: "", additional_description: "", quantity: 0, unit: "", unit_price: 0, fund_source: FUND_SOURCES[0], requires_mfg_cert: false, mfg_cert_qty: 1, mfg_cert_description: "" }]);
        if (onDirty) onDirty();
    };

    const removeItem = (idx: number) => {
        setItems(items.filter((_, i) => i !== idx));
        if (onDirty) onDirty();
    };

    const insertItem = (idx: number) => {
        const newItems = [...items];
        const currentItemNum = parseInt(items[idx]?.item_num);
        const nextNum = !isNaN(currentItemNum) ? (currentItemNum + 1).toString().padStart(3, '0') : "";

        newItems.splice(idx + 1, 0, {
            item_num: nextNum,
            specification: "",
            description: "",
            additional_description: "",
            quantity: 0,
            unit: "",
            unit_price: 0,
            fund_source: FUND_SOURCES[0],
            requires_mfg_cert: false,
            mfg_cert_qty: 1,
            mfg_cert_description: ""
        });
        setItems(newItems);
        if (onDirty) onDirty();
    };

    const updateItem = (index: number, field: string, value: any) => {
        const newItems = [...items];
        let finalValue = value;
        if (field === 'item_num') {
            finalValue = value.toString().replace(/\D/g, '').substring(0, 3);
        }
        // Auto-format specification XXX-XXX
        if (field === 'specification' && /^\d{6}$/.test(value.toString().trim())) {
            const val = value.toString().trim();
            finalValue = val.substring(0, 3) + '-' + val.substring(3);
        }

        newItems[index][field] = finalValue;

        // Autofill logic for specification (global catalog)
        if (field === 'specification') {
            const specCode = finalValue.toString().trim();
            const specInfo = specs[specCode];
            if (specInfo) {
                newItems[index]['description'] = specInfo.description;
                newItems[index]['unit'] = specInfo.unit;
            }
            if ((mfgItemsData as Record<string, boolean>)[specCode] === true) {
                newItems[index]['requires_mfg_cert'] = true;
            } else if ((mfgItemsData as Record<string, boolean>)[specCode] === false) {
                newItems[index]['requires_mfg_cert'] = false;
            }
        }

        setItems(newItems);
        if (onDirty) onDirty();
    };

    const getFieldStyle = (item: any, field: string) => {
        const meta = item.ia_metadata;
        if (!meta || !meta.last_update) return {};
        
        // Solo resaltar si fue en las últimas 24 horas para evitar confusión permanente
        const lastUpdate = new Date(meta.last_update);
        const now = new Date();
        const isRecent = now.getTime() - lastUpdate.getTime() < 1000 * 60 * 60 * 24;
        
        if (!isRecent) return {};

        if (meta.updated_fields?.includes(field)) {
            return { backgroundColor: '#FFFF00', color: '#000000', fontWeight: 'bold' }; // Fondo Amarillo
        }
        if (meta.reviewed_fields?.includes(field)) {
            return { color: '#0000FF', fontWeight: 'bold' }; // Letra Azul
        }
        return {};
    };

    const saveData = async (silent = false) => {
        if (!projectId) return;

        try {
            const { data: existingItems, error: fetchError } = await supabase.from("contract_items").select("id").eq("project_id", projectId);
            if (fetchError) throw fetchError;

            const existingIds = existingItems?.map(item => item.id) || [];

            // Require at least an item_num to consider saving the row
            const validItems = items.filter(item => item.item_num?.trim() !== "");

            const updates = [];
            const inserts = [];

            for (const item of validItems) {
                const { id, created_at, ...rest } = item;
                const payload = { ...rest, project_id: projectId };

                if (id) {
                    updates.push({ id, ...payload });
                } else {
                    inserts.push(payload);
                }
            }

            const currentIds = updates.map(u => u.id);
            const idsToDelete = existingIds.filter(id => !currentIds.includes(id));

            if (idsToDelete.length > 0) {
                const { error: delError } = await supabase.from("contract_items").delete().in("id", idsToDelete);
                if (delError) throw delError;
            }

            if (updates.length > 0) {
                const { error: updateError } = await supabase.from("contract_items").upsert(updates, { onConflict: "id" });
                if (updateError) throw updateError;
            }

            if (inserts.length > 0) {
                const { error: insertError } = await supabase.from("contract_items").insert(inserts);
                if (insertError) throw insertError;
            }

            if (!silent) alert("Partidas actualizadas correctamente");

            await fetchItems(); // Actualizar IDs en estado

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

    return (
        <div className="space-y-6">
            <div className="sticky top-0 z-40 bg-[#F8FAFC]/95 dark:bg-[#020617]/95 backdrop-blur-md pt-4 pb-4 -mx-4 px-4 md:-mx-8 md:px-8 border-b border-slate-200 dark:border-slate-800 flex flex-col items-center justify-between mb-6">
                {readOnly && (
                    <div className="w-full flex justify-center mb-2">
                        <div className="flex items-center gap-2 px-4 py-1.5 bg-red-50 border border-red-100 rounded-xl">
                            <Info size={14} className="text-red-600 shrink-0" />
                            <span className="text-sm font-black text-red-600 uppercase">Esta sección es de solo lectura — los datos se actualizan automáticamente.</span>
                        </div>
                    </div>
                )}
                <div className="w-full flex items-center justify-between">
                    <div className="space-y-1">
                        <h2 className="text-2xl font-bold flex items-center gap-2 font-geist tracking-tight">
                            <ListChecks className="text-primary" />
                            Todas las partidas
                        </h2>
                        <div className="flex items-center gap-2">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                                {readOnly ? 'Total del Contrato (Revisado):' : 'Total del Contrato Original:'}
                            </span>
                            <span className="px-3 py-1 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 rounded-full text-sm font-extrabold border border-emerald-100 dark:border-emerald-800/50">
                                {formatCurrency(React.useMemo(() => {
                                    const computedOriginal = items.reduce((sum, item) =>
                                        roundedAmt(sum + roundedAmt((parseFloat(item.quantity) || 0) * (parseFloat(item.unit_price) || 0), 2), 2)
                                    , 0);
                                    const originalTotal = project?.cost_original || computedOriginal;
                                    if (readOnly) {
                                        const approvedCHOTotal = chos
                                            .filter((c: any) => c.doc_status === 'Aprobado')
                                            .reduce((sum: number, c: any) => roundedAmt(sum + (parseFloat(c.proposed_change) || 0), 2), 0);
                                        return roundedAmt(originalTotal + approvedCHOTotal, 2);
                                    }
                                    return originalTotal;
                                }, [items, chos, readOnly, project]))}
                            </span>
                        </div>
                    </div>

                    <div className="flex-1 max-w-md mx-6">
                        <div className="relative group">
                            <input 
                                type="text"
                                placeholder="Buscar por item, especificación o descripción..."
                                className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 pl-4 pr-4 text-sm font-medium focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all outline-none"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                            />
                        </div>
                    </div>

                    <div className="flex gap-3">
                        {/* Los botones ahora son flotantes para mayor accesibilidad */}
                    </div>
                </div>
            </div>

            <FloatingFormActions
                actions={[
                    {
                        label: "Imprimir",
                        icon: <Printer />,
                        onClick: () => window.print(),
                        description: "Imprimir esta sección de Partidas de Contrato",
                        variant: 'secondary' as const,
                        size: 'small' as const
                    },

                    !readOnly ? {
                        label: loading ? "Guardando..." : "Guardar cambios",
                        icon: <Save />,
                        onClick: () => saveData(false),
                        description: "Guardar todos los cambios realizados en las partidas y refrescar balances",
                        variant: 'primary' as const,
                        disabled: loading
                    } : null
                ].filter(Boolean) as any}
            />

            {loading && (
                <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-white/60 dark:bg-slate-950/60 backdrop-blur-sm">
                    <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin mb-3"></div>
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Guardando partidas...</span>
                </div>
            )}

            <div className="card overflow-x-auto overflow-y-auto p-0 border-none shadow-sm" style={{ maxHeight: '70vh' }}>
                <table className="w-full text-left border-collapse">
                    <thead className="text-slate-400 uppercase text-[10px] font-extrabold border-b border-slate-100 dark:border-slate-800 sticky top-0 z-20 select-none" style={{ backgroundColor: '#0f172a' }}>
                        <tr>
                            <th onClick={() => handleSort('item_num')} className="pl-3 pr-1 py-2 min-w-[68px] text-center cursor-pointer hover:text-white transition-colors" title="Ordenar por # Item">
                                <span className="inline-flex items-center gap-1"># Item <span className={sortConfig.key === 'item_num' ? 'text-primary font-black' : 'text-slate-600'}>{sortConfig.key === 'item_num' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '↕'}</span></span>
                            </th>
                            <th onClick={() => handleSort('specification')} className="px-1 py-2 min-w-[100px] text-center cursor-pointer hover:text-white transition-colors" title="Ordenar por Especificación">
                                <span className="inline-flex items-center gap-1">Espec. <span className={sortConfig.key === 'specification' ? 'text-primary font-black' : 'text-slate-600'}>{sortConfig.key === 'specification' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '↕'}</span></span>
                            </th>
                            <th onClick={() => handleSort('description')} className="px-1 py-2 min-w-[200px] cursor-pointer hover:text-white transition-colors" title="Ordenar por Descripción">
                                <span className="inline-flex items-center gap-1">Descripción <span className={sortConfig.key === 'description' ? 'text-primary font-black' : 'text-slate-600'}>{sortConfig.key === 'description' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '↕'}</span></span>
                            </th>
                            <th onClick={() => handleSort('quantity')} className="px-1 py-2 min-w-[90px] text-right cursor-pointer hover:text-white transition-colors" title="Ordenar por Cantidad Original">
                                <span className="inline-flex items-center gap-1 justify-end">Cant. Orig. <span className={sortConfig.key === 'quantity' ? 'text-primary font-black' : 'text-slate-600'}>{sortConfig.key === 'quantity' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '↕'}</span></span>
                            </th>
                            {readOnly && (
                                <th onClick={() => handleSort('cho_qty')} className="px-1 py-2 min-w-[90px] text-right text-blue-400 cursor-pointer hover:text-blue-200 transition-colors" title="Ordenar por Cantidad CHO">
                                    <span className="inline-flex items-center gap-1 justify-end">Cant. CHO <span className={sortConfig.key === 'cho_qty' ? 'text-blue-300 font-black' : 'text-blue-900'}>{sortConfig.key === 'cho_qty' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '↕'}</span></span>
                                </th>
                            )}
                            {readOnly && (
                                <th onClick={() => handleSort('total_qty')} className="px-1 py-2 min-w-[90px] text-right font-black cursor-pointer hover:text-white transition-colors" title="Ordenar por Cantidad Total">
                                    <span className="inline-flex items-center gap-1 justify-end">Cant. Total <span className={sortConfig.key === 'total_qty' ? 'text-primary font-black' : 'text-slate-600'}>{sortConfig.key === 'total_qty' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '↕'}</span></span>
                                </th>
                            )}
                            <th onClick={() => handleSort('unit')} className="px-1 py-2 min-w-[70px] text-center cursor-pointer hover:text-white transition-colors" style={{fontSize:'9px'}} title="Ordenar por Unidad">
                                <span className="inline-flex items-center gap-1">Unid. <span className={sortConfig.key === 'unit' ? 'text-primary font-black' : 'text-slate-600'}>{sortConfig.key === 'unit' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '↕'}</span></span>
                            </th>
                            <th onClick={() => handleSort('unit_price')} className="px-1 py-2 min-w-[110px] text-right cursor-pointer hover:text-white transition-colors" title="Ordenar por Precio Unitario">
                                <span className="inline-flex items-center gap-1 justify-end">U.P. ($) <span className={sortConfig.key === 'unit_price' ? 'text-primary font-black' : 'text-slate-600'}>{sortConfig.key === 'unit_price' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '↕'}</span></span>
                            </th>
                            <th onClick={() => handleSort('amount')} className="px-1 py-2 min-w-[120px] text-right cursor-pointer hover:text-white transition-colors" title="Ordenar por Monto">
                                <span className="inline-flex items-center gap-1 justify-end">{readOnly ? 'Amount Final ($)' : 'Amount ($)'} <span className={sortConfig.key === 'amount' ? 'text-primary font-black' : 'text-slate-600'}>{sortConfig.key === 'amount' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '↕'}</span></span>
                            </th>
                            <th onClick={() => handleSort('fund_source')} className="px-1 py-2 min-w-[110px] text-center cursor-pointer hover:text-white transition-colors" title="Ordenar por Fondo">
                                <span className="inline-flex items-center gap-1">Fondos <span className={sortConfig.key === 'fund_source' ? 'text-primary font-black' : 'text-slate-600'}>{sortConfig.key === 'fund_source' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '↕'}</span></span>
                            </th>
                            <th onClick={() => handleSort('requires_mfg_cert')} className="px-1 py-2 min-w-[48px] text-center cursor-pointer hover:text-white transition-colors" title="Ordenar por Requisito de Certificado de Manufactura">
                                <span className="inline-flex items-center gap-1">CM <span className={sortConfig.key === 'requires_mfg_cert' ? 'text-primary font-black' : 'text-slate-600'}>{sortConfig.key === 'requires_mfg_cert' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '↕'}</span></span>
                            </th>
                            <th className="px-1 py-2 min-w-[64px]"></th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
                        {items
                                .map((item, originalIndex) => ({ item, originalIndex }))
                                .filter(({ item }) => {
                                    // Si solo queremos originales, filtramos los que tengan cantidad original 0
                                    // Pero los items recién creados (sin id) siempre se muestran para que el usuario pueda editarlos
                                    if (onlyOriginals && item.id && (parseFloat(item.quantity) || 0) <= 0) return false;

                                    if (!searchTerm) return true;
                                    const s = searchTerm.toLowerCase().trim();
                                    return (
                                        item.item_num?.toLowerCase().includes(s) ||
                                        item.specification?.toLowerCase().includes(s) ||
                                        item.description?.toLowerCase().includes(s) ||
                                        item.additional_description?.toLowerCase().includes(s)
                                    );
                                })
                                .sort((a, b) => {
                                    return compareItemsByColumn(a.item, b.item, sortConfig.key, sortConfig.direction, {
                                        cho_qty: (it) => getCHOQty(it.item_num, readOnly),
                                        total_qty: (it) => (parseFloat(it.quantity) || 0) + getCHOQty(it.item_num, readOnly),
                                        amount: (it) => roundedAmt((parseFloat(it.quantity) || 0) * (parseFloat(it.unit_price) || 0), 2)
                                    });
                                })
                                .map(({ item, originalIndex: idx }) => {
                            const choQty = getCHOQty(item.item_num, readOnly);
                            const totalQty = (parseFloat(item.quantity) || 0) + choQty;
                            const amountFinal = roundedAmt((parseFloat(item.quantity) || 0) * (parseFloat(item.unit_price) || 0), 2);

                            const paidBreakdown = certs.map(cert => {
                                const certItems = Array.isArray(cert.items) ? cert.items : [];
                                const itemInCert = certItems.find((it: any) => it.item_num === item.item_num);
                                if (!itemInCert) return null;
                                return {
                                    certNum: cert.cert_num,
                                    periodTo: cert.wp_up_to || cert.cert_date,
                                    qty: parseFloat(itemInCert.quantity) || 0,
                                    amount: roundedAmt((parseFloat(itemInCert.quantity) || 0) * (parseFloat(item.unit_price) || 0), 2)
                                };
                            }).filter(Boolean).filter((b: any) => b.qty !== 0);

                            const choBreakdown = chos.map(cho => {
                                const choItems = Array.isArray(cho.items) ? cho.items : [];
                                const itemInCho = choItems.find((it: any) => it.item_num === item.item_num);
                                if (!itemInCho) return null;
                                return {
                                    choNum: cho.cho_num,
                                    amendmentLetter: cho.amendment_letter,
                                    date: cho.cho_date,
                                    qty: parseFloat(itemInCho.quantity) || 0,
                                    unitPrice: parseFloat(itemInCho.unit_price) || 0,
                                    amount: roundedAmt((parseFloat(itemInCho.quantity) || 0) * (parseFloat(itemInCho.unit_price) || 0), 2)
                                };
                            }).filter(Boolean);

                            const paidQty = paidBreakdown.reduce((sum, b) => sum + (b?.qty || 0), 0);
                            const remainingQty = totalQty - paidQty;
                            const mosInfo = mosBalancesByItem[normalizeItemNumKey(item.item_num)];

                            const isLSItem = item.unit === 'LS' || item.unit === 'LUMP SUM';
                            const mfgUnitLabel = isLSItem ? 'CM' : (item.unit || '');
                            const itemMfgCerts = mfgCerts.filter((mc) => {
                                if (mc.is_multiple && Array.isArray(mc.item_ids)) {
                                    return item.id ? mc.item_ids.includes(item.id) : false;
                                }
                                if (item.id && mc.item_id === item.id) return true;
                                if (!mc.item_id && mc.item_num && item.item_num) {
                                    return normalizeItemNumKey(mc.item_num) === normalizeItemNumKey(item.item_num);
                                }
                                return false;
                            });
                            const mfgBreakdown = itemMfgCerts.map((mc) => {
                                const qty = mc.is_multiple
                                    ? (parseFloat(mc.multiple_quantities?.[item.id] ?? mc.quantity) || 0)
                                    : (parseFloat(mc.quantity) || 0);
                                return {
                                    id: mc.id,
                                    manufacturerName: mc.manufacturer_name,
                                    materialDescription: mc.material_description,
                                    certDate: mc.cert_date,
                                    qty,
                                    validationStatus: mc.validation_status
                                };
                            });
                            const totalMfgQty = mfgBreakdown.reduce((sum, m) => sum + (m.qty || 0), 0);
                            const mfgTargetQty = isLSItem ? (parseFloat(item.mfg_cert_qty) || 1) : paidQty;
                            const mfgBalance = totalMfgQty - mfgTargetQty;
                            const itemMfgDocs = getMfgDocsForItem(item.item_num);

                            return (
                                <React.Fragment key={idx}>
                                    <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-900/30 transition-colors align-top">
                                        <td className="pl-3 pr-1 py-1.5">
                                            <div className="relative group flex justify-center">
                                                <input
                                                type="text"
                                                maxLength={3}
                                                disabled={readOnly}
                                                className={`input-field text-[10px] text-center font-bold h-8 !py-1 transition-all ${readOnly ? 'bg-transparent border-none' : ''} ${parseFloat(item.quantity) === 0 && choQty > 0 ? 'ring-2 ring-blue-500 ring-offset-1' : ''}`}
                                                style={{ backgroundColor: readOnly ? 'white' : ((parseFloat(item.quantity) === 0 && choQty > 0) ? 'white' : '#66FF99'), ...getFieldStyle(item, 'item_num') }}
                                                value={item.item_num ? String(parseInt(item.item_num, 10) || item.item_num) : ""}
                                                onChange={(e) => updateItem(idx, 'item_num', e.target.value)}
                                                onBlur={(e) => {
                                                    const val = e.target.value;
                                                    if (val !== "" && !isNaN(parseInt(val))) {
                                                        updateItem(idx, 'item_num', String(parseInt(val, 10)));
                                                    }
                                                }}
                                                />
                                                {parseFloat(item.quantity) === 0 && choQty > 0 && (
                                                    <span className="absolute -top-2 -right-1 px-1 py-0.5 bg-blue-600 text-white text-[7px] font-black rounded shadow-sm animate-pulse whitespace-nowrap z-10 border border-white leading-none">
                                                        CHO
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-1 py-1.5">
                                            <input type="text" title={item.specification || ""} disabled={readOnly} className="input-field text-[8px] tracking-tighter text-center h-8 !py-1 !px-0.5" style={{ backgroundColor: readOnly ? 'white' : ((parseFloat(item.quantity) === 0 && choQty > 0) ? 'white' : '#66FF99'), ...getFieldStyle(item, 'specification') }} value={item.specification || ""} onChange={(e) => updateItem(idx, 'specification', e.target.value)} />
                                        </td>
                                        <td className="px-1 py-1.5">
                                            <div className="space-y-1">
                                                <input type="text" title={item.description || ""} disabled={readOnly} className="input-field text-xs h-8 !py-1" style={{ backgroundColor: readOnly ? 'white' : ((parseFloat(item.quantity) === 0 && choQty > 0) ? 'white' : '#66FF99'), ...getFieldStyle(item, 'description') }} value={item.description || ""} onChange={(e) => updateItem(idx, 'description', e.target.value)} />
                                                {readOnly ? (
                                                    item.additional_description ? (
                                                        <div title={item.additional_description} className="text-[10px] italic text-emerald-700 font-semibold px-1 leading-tight">
                                                            ({item.additional_description})
                                                        </div>
                                                    ) : null
                                                ) : (
                                                    <input type="text" title={item.additional_description || ""} className="input-field text-[10px] h-6 !py-0.5" style={{ backgroundColor: ((parseFloat(item.quantity) === 0 && choQty > 0) ? 'white' : '#66FF99'), ...getFieldStyle(item, 'additional_description') }} value={item.additional_description || ""} onChange={(e) => updateItem(idx, 'additional_description', e.target.value)} placeholder="Descripción Adicional..." />
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-1 py-1.5">
                                            <input type="number" disabled={readOnly} className="input-field text-[9px] text-right h-8 !py-1" style={{ backgroundColor: readOnly ? 'white' : ((parseFloat(item.quantity) === 0 && choQty > 0) ? 'white' : '#66FF99'), ...getFieldStyle(item, 'quantity') }} value={isNaN(item.quantity) ? "" : item.quantity} onChange={(e) => updateItem(idx, 'quantity', e.target.value === "" ? 0 : parseFloat(e.target.value))} />
                                        </td>
                                        {readOnly && (
                                            <td className="px-1 py-1.5 text-right text-[10px] font-bold text-blue-600 pr-4">
                                                {choQty !== 0 ? formatNumber(choQty) : "-"}
                                            </td>
                                        )}
                                        {readOnly && (
                                            <td className="px-1 py-1.5 text-right text-[10px] font-black pr-4">
                                                {formatNumber(totalQty)}
                                            </td>
                                        )}
                                        <td className="px-1 py-1.5 text-center">
                                            <input type="text" disabled={readOnly} className="input-field uppercase h-8 !py-1 text-center px-1" style={{ fontSize: '9px', backgroundColor: readOnly ? 'white' : ((parseFloat(item.quantity) === 0 && choQty > 0) ? 'white' : '#66FF99'), ...getFieldStyle(item, 'unit') }} value={item.unit || ""} onChange={(e) => updateItem(idx, 'unit', e.target.value)} />
                                        </td>
                                        <td className="px-1 py-1.5">
                                             <input 
                                                 type="text" 
                                                 inputMode="decimal"
                                                 disabled={readOnly}
                                                 className="input-field text-[10px] text-right font-medium h-8 !py-1" 
                                                 style={{ backgroundColor: readOnly ? 'white' : ((parseFloat(item.quantity) === 0 && choQty > 0) ? 'white' : '#66FF99'), ...getFieldStyle(item, 'unit_price') }} 
                                                 list={`prices-${idx}`}
                                                 value={(item.unit_price === 0 || item.unit_price === "0") ? "" : (item.unit_price ?? "")} 
                                                 onChange={(e) => {
                                                     const raw = e.target.value;
                                                     if (raw === '' || raw === '-' || /^-?[0-9]*\.?[0-9]*$/.test(raw)) {
                                                         updateItem(idx, 'unit_price', raw === '' ? 0 : raw);
                                                     }
                                                 }}
                                                 onBlur={(e) => {
                                                     const v = parseFloat(e.target.value);
                                                     if (!isNaN(v)) updateItem(idx, 'unit_price', v);
                                                     else if (e.target.value === '' || e.target.value === '-') updateItem(idx, 'unit_price', 0);
                                                 }}
                                             />
                                             <datalist id={`prices-${idx}`}>
                                                 {(priceSuggestions[item.specification?.trim()] || []).map(p => (
                                                     <option key={p} value={p} />
                                                 ))}
                                             </datalist>
                                         </td>
                                        <td className="px-1 py-1.5 text-right font-black text-xs text-primary pr-4">
                                            {formatCurrency(amountFinal)}
                                        </td>
                                        <td className="px-1 py-1.5">
                                            <select
                                                className="input-field text-[10px] font-bold h-8 !py-1"
                                                disabled={readOnly}
                                                style={{ backgroundColor: readOnly ? 'white' : ((parseFloat(item.quantity) === 0 && choQty > 0) ? 'white' : '#66FF99') }}
                                                value={item.fund_source || ""}
                                                onChange={(e) => updateItem(idx, 'fund_source', e.target.value)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Tab' && !e.shiftKey && idx === items.length - 1) {
                                                        addItem();
                                                    }
                                                }}
                                            >
                                                {FUND_SOURCES.map(f => <option key={f} value={f}>{f}</option>)}
                                            </select>
                                        </td>
                                        <td className="px-1 py-1.5 text-center">
                                            <label
                                                title="Requiere Cert. Manufactura"
                                                className={`inline-flex items-center justify-center w-6 h-6 rounded cursor-pointer border-2 transition-all ${item.requires_mfg_cert
                                                    ? 'bg-amber-500 border-amber-500 text-white'
                                                    : 'border-slate-300 hover:border-amber-400'
                                                    }`}
                                                style={!item.requires_mfg_cert ? { backgroundColor: (parseFloat(item.quantity) === 0 && choQty > 0) ? 'white' : '#66FF99' } : {}}
                                            >
                                                <input
                                                    type="checkbox"
                                                    className="sr-only"
                                                    checked={!!item.requires_mfg_cert}
                                                    onChange={(e) => updateItem(idx, 'requires_mfg_cert', e.target.checked)}
                                                />
                                                {item.requires_mfg_cert && (
                                                    <svg viewBox="0 0 12 12" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2">
                                                        <polyline points="1,6 5,10 11,2" />
                                                    </svg>
                                                )}
                                            </label>
                                            {item.requires_mfg_cert && (item.unit === 'LS' || item.unit === 'LUMP SUM') && (
                                                <div className="mt-1 flex flex-col gap-1 items-center">
                                                    <input
                                                        type="number"
                                                        title="Cantidad de CMs Requeridos"
                                                        className="w-10 h-5 text-[10px] text-center font-bold border border-amber-300 rounded block"
                                                        value={item.mfg_cert_qty || 1}
                                                        min={1}
                                                        onChange={(e) => updateItem(idx, 'mfg_cert_qty', parseInt(e.target.value) || 1)}
                                                    />
                                                    <input
                                                        type="text"
                                                        title="Descripción del material que requiere CM"
                                                        placeholder="Descripción material CM..."
                                                        className="w-20 h-5 text-[9px] text-center border border-amber-200 rounded block px-1"
                                                        value={item.mfg_cert_description || ''}
                                                        onChange={(e) => updateItem(idx, 'mfg_cert_description', e.target.value)}
                                                    />
                                                </div>
                                            )}
                                        </td>
                                        <td className="px-1 py-1.5 text-center">
                                            <div className="flex flex-col gap-1.5 items-center">
                                                <div className="flex gap-1.5">
                                                    <button
                                                        onClick={() => setExpandedItem(expandedItem === idx ? null : idx)}
                                                        className={`transition-all rounded-full p-1 shadow-sm transform hover:scale-110 ${expandedItem === idx ? 'bg-blue-600 text-white ring-2 ring-blue-300' : 'bg-blue-100/80 text-blue-600 hover:bg-blue-500 hover:text-white'}`}
                                                        title="Ver desglose de pagos detallado"
                                                    >
                                                        <Info size={14} strokeWidth={2.5} />
                                                    </button>
                                                    {!readOnly && (
                                                        <button
                                                            onClick={() => insertItem(idx)}
                                                            className="bg-emerald-100 text-emerald-600 hover:bg-emerald-500 hover:text-white transition-all rounded-full p-1 shadow-sm transform hover:scale-110"
                                                            title="Insertar item debajo"
                                                        >
                                                            <PlusSquare size={14} strokeWidth={2.5} />
                                                        </button>
                                                    )}
                                                </div>
                                                {!readOnly && (
                                                    <button type="button" onClick={() => removeItem(idx)} className="text-slate-300 hover:text-red-500 transition-colors" title="Eliminar partida">
                                                        <Trash2 size={14} />
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                    {expandedItem === idx && (
                                        <tr className="bg-blue-50/30 dark:bg-blue-900/10 border-l-2 border-blue-400">
                                            <td colSpan={12} className="px-4 py-4">
                                                <div className="flex flex-col gap-3">
                                                    <div className="flex flex-wrap justify-between items-center gap-4 bg-white dark:bg-slate-800 p-3 rounded-lg border border-slate-100 dark:border-slate-700 shadow-sm">
                                                        <div className="space-y-1">
                                                            <span className="text-[10px] font-bold text-slate-400 uppercase">Resumen de Monthly payments</span>
                                                            <h6 className="text-sm font-black text-slate-700 dark:text-slate-200">Partida {item.item_num}</h6>
                                                        </div>
                                                        <div className="flex flex-wrap gap-6 items-center">
                                                            <div className="text-right">
                                                                <div className="text-[10px] uppercase font-bold text-slate-400">Cant. Total</div>
                                                                <div className="text-sm font-black text-slate-700">{formatNumber(totalQty)}</div>
                                                            </div>
                                                            <div className="text-right">
                                                                <div className="text-[10px] uppercase font-bold text-slate-400">Sumatoria Pagada</div>
                                                                <div className="text-sm font-black text-emerald-600">
                                                                    {formatNumber(paidQty)}
                                                                    <span className="text-xs text-slate-400 font-normal ml-1">({totalQty ? ((paidQty / totalQty) * 100).toFixed(0) : 0}%)</span>
                                                                </div>
                                                            </div>
                                                            <div className="text-right">
                                                                <div className="text-[10px] uppercase font-bold text-slate-400">Balance Disponible</div>
                                                                <div className="text-sm font-black text-blue-600">{formatNumber(remainingQty)}</div>
                                                            </div>
                                                            <div className="text-right pl-6 border-l border-slate-100 dark:border-slate-700 ml-2">
                                                                <div className="text-[10px] uppercase font-bold text-primary tracking-wider">Resultado Económico</div>
                                                                <div className="text-xl font-black text-primary leading-none mt-1">
                                                                    {formatCurrency(roundedAmt(paidQty * (parseFloat(item.unit_price) || 0), 2))}
                                                                </div>
                                                                <div className="text-[9px] font-bold text-slate-400 uppercase mt-1">de {formatCurrency(amountFinal)}</div>
                                                            </div>
                                                            <div className="text-right pl-6 border-l border-slate-100 dark:border-slate-700 ml-2">
                                                                <div className="text-[10px] uppercase font-bold text-blue-600 tracking-wider">Balance ($)</div>
                                                                <div className="text-xl font-black text-blue-600 leading-none mt-1">
                                                                    {formatCurrency(roundedAmt(remainingQty * (parseFloat(item.unit_price) || 0), 2))}
                                                                </div>
                                                                <div className="text-[9px] font-bold text-slate-400 uppercase mt-1">Pendiente</div>
                                                            </div>
                                                            {mosInfo && mosInfo.balance > 0.01 && (
                                                                <div className="text-right pl-6 border-l border-amber-200/70 dark:border-amber-800/50 ml-2">
                                                                    <div className="text-[10px] uppercase font-bold text-amber-600 dark:text-amber-400 tracking-wider flex items-center justify-end gap-1">
                                                                        <Package size={11} />
                                                                        Material on Site
                                                                    </div>
                                                                    <div className="text-xl font-black text-amber-600 dark:text-amber-400 leading-none mt-1">
                                                                        {formatCurrency(mosInfo.balance)}
                                                                    </div>
                                                                    <div className="text-[9px] font-bold text-slate-400 uppercase mt-1">
                                                                        {mosInfo.qty > 0 ? `${formatNumber(mosInfo.qty)} ${item.unit || ''}`.trim() : 'En sitio'}
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>

                                                    <div className="grid grid-cols-1 gap-4">
                                                        {/* CHOs Horizontal Breakdown */}
                                                        <div className="bg-white dark:bg-slate-800 rounded-lg border border-slate-100 dark:border-slate-700 shadow-sm overflow-hidden">
                                                            <div className="bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700 p-2 px-3">
                                                                <span className="text-[10px] font-bold text-slate-400 uppercase">Enmiendas (Órdenes de Cambio)</span>
                                                            </div>
                                                            <div className="p-4 overflow-x-auto flex flex-nowrap gap-8 min-w-max items-center">
                                                                {choBreakdown.length > 0 ? (
                                                                    <>
                                                                        {choBreakdown.map((b, i) => (
                                                                            <div key={`cho-${i}`} className="flex flex-col items-center min-w-[70px]">
                                                                                <span className="text-[11px] font-bold text-blue-600 whitespace-nowrap">CHO #{b?.choNum}{b?.amendmentLetter}</span>
                                                                                {b?.date && <span className="text-[9px] text-slate-400 mb-1 whitespace-nowrap">{new Date(b.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: '2-digit' })}</span>}
                                                                                <span className={`text-sm font-black ${b?.qty && b.qty > 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                                                                                    {b?.qty && b.qty > 0 ? `+${formatNumber(b.qty)}` : formatNumber(b?.qty)}
                                                                                    <span className="text-[9px] font-bold ml-1 opacity-70">{item.unit}</span>
                                                                                </span>
                                                                                <span className="text-[10px] font-medium text-slate-400 mt-1">{b?.amount ? formatCurrency(b.amount) : formatCurrency(0)}</span>
                                                                            </div>
                                                                        ))}
                                                                        <div className="border-l-2 border-slate-100 dark:border-slate-700 h-10 mx-2"></div>
                                                                        <div className="flex flex-col items-center min-w-[70px]">
                                                                            <span className="text-[11px] font-bold text-blue-600 mb-2 whitespace-nowrap">TOTAL CHO</span>
                                                                            <span className={`text-sm font-black ${choQty > 0 ? 'text-emerald-600' : (choQty < 0 ? 'text-red-500' : 'text-slate-700')}`}>
                                                                                {choQty > 0 ? `+${formatNumber(choQty)}` : formatNumber(choQty)}
                                                                                <span className="text-[9px] font-bold ml-1 opacity-70">{item.unit}</span>
                                                                            </span>
                                                                            <span className="text-[10px] font-bold text-slate-400 mt-1">{formatCurrency(roundedAmt(choQty * (parseFloat(item.unit_price) || 0), 2))}</span>
                                                                        </div>
                                                                    </>
                                                                ) : (
                                                                    <div className="text-xs font-bold text-slate-400 italic">No hay órdenes de cambio registradas que modifiquen esta partida.</div>
                                                                )}
                                                            </div>
                                                        </div>

                                                        {/* Certifications Horizontal Breakdown */}
                                                        <div className="bg-white dark:bg-slate-800 rounded-lg border border-slate-100 dark:border-slate-700 shadow-sm">
                                                            <div className="bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700 p-2 px-3">
                                                                <span className="text-[10px] font-bold text-slate-400 uppercase">Monthly payments Registrados (Certificaciones)</span>
                                                            </div>
                                                            <div className="p-4 overflow-x-auto">
                                                                <div className="flex flex-nowrap gap-8 items-center w-max">
                                                                {paidBreakdown.length > 0 ? (
                                                                    <>
                                                                        {paidBreakdown.map((b, i) => (
                                                                            <div key={`cert-${i}`} className="flex flex-col items-center min-w-[70px]">
                                                                                <span className="text-[11px] font-bold text-emerald-600 whitespace-nowrap">CERT #{b?.certNum}</span>
                                                                                {b?.periodTo && <span className="text-[9px] text-slate-400 mb-1 whitespace-nowrap">{new Date(b.periodTo + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: '2-digit' })}</span>}
                                                                                <span className="text-sm font-black text-slate-700">
                                                                                    {formatNumber(b?.qty)}
                                                                                    <span className="text-[9px] font-bold ml-1 opacity-70">{item.unit}</span>
                                                                                </span>
                                                                                <span className="text-[10px] font-medium text-slate-400 mt-1">{b?.amount ? formatCurrency(b.amount) : formatCurrency(0)}</span>
                                                                            </div>
                                                                        ))}
                                                                        <div className="border-l-2 border-slate-100 dark:border-slate-700 h-10 mx-2"></div>
                                                                        <div className="flex flex-col items-center min-w-[70px]">
                                                                            <span className="text-[11px] font-bold text-emerald-600 mb-2 whitespace-nowrap">PAGADO</span>
                                                                            <span className="text-sm font-black text-emerald-600">
                                                                                {formatNumber(paidQty)}
                                                                                <span className="text-[9px] font-bold ml-1 opacity-70">{item.unit}</span>
                                                                            </span>
                                                                            <span className="text-[10px] font-bold text-emerald-600 mt-1">{formatCurrency(roundedAmt(paidQty * (parseFloat(item.unit_price) || 0), 2))}</span>
                                                                        </div>
                                                                    </>
                                                                ) : (
                                                                    <div className="text-xs font-bold text-slate-400 italic">Esta partida no ha sido cobrada en ninguna certificación todavía.</div>
                                                                )}
                                                                </div>
                                                            </div>
                                                        </div>

                                                        {/* Manufacturing Certificates Horizontal Breakdown */}
                                                        <div className="bg-white dark:bg-slate-800 rounded-lg border border-slate-100 dark:border-slate-700 shadow-sm">
                                                            <div className="bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700 p-2 px-3 flex flex-wrap items-center justify-between gap-2">
                                                                <div className="flex items-center gap-2">
                                                                    <Factory size={12} className="text-amber-500" />
                                                                    <span className="text-[10px] font-bold text-slate-400 uppercase">Certificados de Manufactura</span>
                                                                    {item.requires_mfg_cert && (
                                                                        <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 text-[9px] font-black uppercase">
                                                                            Requerido{isLSItem ? ` (${item.mfg_cert_qty || 1} CM)` : ''}
                                                                        </span>
                                                                    )}
                                                                    {item.requires_mfg_cert && item.mfg_cert_description && (
                                                                        <span className="text-[10px] text-slate-400 italic truncate max-w-[260px]" title={item.mfg_cert_description}>
                                                                            • {item.mfg_cert_description}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {itemMfgDocs.length > 0 && (
                                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                                        {itemMfgDocs.map((doc) => (
                                                                            <button
                                                                                key={doc.id || doc.storage_path || doc.file_name}
                                                                                type="button"
                                                                                disabled={!doc.storage_path || openingDocPath === doc.storage_path}
                                                                                onClick={() => doc.storage_path && openMfgDoc(doc.storage_path)}
                                                                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800/60 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-[10px] font-bold transition-colors disabled:opacity-50"
                                                                                title={`Abrir archivo: ${doc.file_name}`}
                                                                            >
                                                                                {openingDocPath === doc.storage_path ? (
                                                                                    <Loader2 size={11} className="animate-spin" />
                                                                                ) : (
                                                                                    <FileText size={11} />
                                                                                )}
                                                                                <span className="max-w-[180px] truncate">{doc.file_name}</span>
                                                                                <ExternalLink size={10} />
                                                                            </button>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>
                                                            <div className="p-4 overflow-x-auto">
                                                                <div className="flex flex-nowrap gap-8 items-center w-max">
                                                                {mfgBreakdown.length > 0 ? (
                                                                    <>
                                                                        {mfgBreakdown.map((m, i) => (
                                                                            <div key={`mfg-${m.id || i}`} className="flex flex-col items-center min-w-[110px] max-w-[180px]">
                                                                                <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 truncate max-w-full text-center" title={m.manufacturerName || 'Sin fabricante'}>
                                                                                    {m.manufacturerName || 'Sin fabricante'}
                                                                                </span>
                                                                                {m.certDate && (
                                                                                    <span className="text-[9px] text-slate-400 mb-1 whitespace-nowrap">
                                                                                        {new Date(`${String(m.certDate).slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: '2-digit' })}
                                                                                    </span>
                                                                                )}
                                                                                <span className="text-sm font-black text-slate-700 dark:text-slate-200">
                                                                                    {formatNumber(m.qty)}
                                                                                    {mfgUnitLabel && <span className="text-[9px] font-bold ml-1 opacity-70">{mfgUnitLabel}</span>}
                                                                                </span>
                                                                                {m.materialDescription && (
                                                                                    <span className="text-[10px] font-medium text-slate-400 mt-1 truncate max-w-full text-center" title={m.materialDescription}>
                                                                                        {m.materialDescription}
                                                                                    </span>
                                                                                )}
                                                                                {m.validationStatus && (
                                                                                    <span className={`mt-1 px-1.5 py-0.5 rounded text-[8px] font-black uppercase ${
                                                                                        m.validationStatus === 'CUMPLE'
                                                                                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                                                                                            : m.validationStatus === 'REVISAR'
                                                                                                ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                                                                                                : 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300'
                                                                                    }`}>
                                                                                        {m.validationStatus}
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        ))}
                                                                        <div className="border-l-2 border-slate-100 dark:border-slate-700 h-10 mx-2"></div>
                                                                        <div className="flex flex-col items-center min-w-[90px]">
                                                                            <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 mb-1 whitespace-nowrap">TOTAL CM</span>
                                                                            <span className="text-sm font-black text-amber-600 dark:text-amber-400">
                                                                                {formatNumber(totalMfgQty)}
                                                                                {mfgUnitLabel && <span className="text-[9px] font-bold ml-1 opacity-70">{mfgUnitLabel}</span>}
                                                                            </span>
                                                                            {item.requires_mfg_cert && (
                                                                                <span className={`text-[10px] font-bold mt-1 whitespace-nowrap ${
                                                                                    mfgBalance < -0.001
                                                                                        ? 'text-red-500'
                                                                                        : Math.abs(mfgBalance) <= 0.001
                                                                                            ? 'text-emerald-600 dark:text-emerald-400'
                                                                                            : 'text-blue-600 dark:text-blue-400'
                                                                                }`}>
                                                                                    {mfgBalance < -0.001
                                                                                        ? `Faltan ${formatNumber(Math.abs(mfgBalance))} ${mfgUnitLabel}`
                                                                                        : isLSItem
                                                                                            ? 'Completo'
                                                                                            : Math.abs(mfgBalance) <= 0.001
                                                                                                ? 'Completo'
                                                                                                : `Disp: ${formatNumber(mfgBalance)} ${mfgUnitLabel}`}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                    </>
                                                                ) : (
                                                                    <div className={`text-xs font-bold italic ${item.requires_mfg_cert ? 'text-amber-600/80 dark:text-amber-400/80' : 'text-slate-400'}`}>
                                                                        {item.requires_mfg_cert
                                                                            ? 'Esta partida requiere certificado de manufactura, pero no hay certificados registrados todavía.'
                                                                            : 'No hay certificados de manufactura registrados para esta partida.'}
                                                                    </div>
                                                                )}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                </React.Fragment>
                            );
                        })}
                        {!readOnly && (
                            <tr>
                                <td colSpan={12} className="px-4 py-3 border-t border-slate-100 dark:border-slate-800">
                                    <button
                                        type="button"
                                        onClick={addItem}
                                        className="text-xs font-bold text-primary hover:underline flex items-center gap-1"
                                    >
                                        <Plus size={14} />
                                        Añadir Item
                                    </button>
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
});

export default ItemsForm;
