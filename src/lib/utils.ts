/**
 * Tradución de la función VBA RoundedAmt para redondeo bancario específico (Banker's Rounding variant)
 * Utilizada para cálculos de dinero en todo el programa.
 */
export function roundedAmt(value: number | string | null | undefined, digits: number = 2): number {
    if (value === null || value === undefined) return 0;

    const valStr = String(value).trim();
    const val = parseFloat(valStr);

    if (isNaN(val) || !isFinite(val) || val === 0) return 0;

    const sign = val < 0 ? -1 : 1;
    const rawAbsVal = Math.abs(val);
    // Limpia ruido de punto flotante IEEE-754 (ej: 1919410.3599999999 -> 1919410.36, 19726.274999999998 -> 19726.275)
    const absVal = rawAbsVal < 1e13 ? Number(rawAbsVal.toPrecision(15)) : rawAbsVal;
    let absValStr = String(absVal);

    // Expandir notación científica si aplica (ej: 1e-7 -> 0.0000001)
    if (absValStr.includes('e') || absValStr.includes('E')) {
        const [coeff, expPart] = absValStr.toLowerCase().split('e');
        const exp = parseInt(expPart, 10);
        const [cInt, cFrac = ''] = coeff.split('.');
        const rawDigits = cInt + cFrac;
        const newDotPos = cInt.length + exp;
        if (newDotPos <= 0) {
            absValStr = '0.' + '0'.repeat(-newDotPos) + rawDigits;
        } else if (newDotPos >= rawDigits.length) {
            absValStr = rawDigits + '0'.repeat(newDotPos - rawDigits.length);
        } else {
            absValStr = rawDigits.slice(0, newDotPos) + '.' + rawDigits.slice(newDotPos);
        }
    }

    const dotIndex = absValStr.indexOf('.');
    if (dotIndex === -1) {
        const res = absVal * sign;
        return Object.is(res, -0) ? 0 : res;
    }

    const intPart = absValStr.slice(0, dotIndex);
    const fracPart = absValStr.slice(dotIndex + 1);
    const safeDigits = Math.max(0, Math.floor(digits));

    if (fracPart.length <= safeDigits) {
        const res = absVal * sign;
        return Object.is(res, -0) ? 0 : res;
    }

    const keptFrac = fracPart.slice(0, safeDigits);
    const dropped = fracPart.slice(safeDigits);
    const firstFigDropped = parseInt(dropped.charAt(0), 10);
    const hasTrailingNonZero = /[1-9]/.test(dropped.slice(1));

    const keptStr = intPart + keptFrac;
    const lastFigKept = parseInt(keptStr.charAt(keptStr.length - 1), 10);

    let shouldRoundUp = false;
    if (firstFigDropped > 5) {
        shouldRoundUp = true;
    } else if (firstFigDropped === 5) {
        if (hasTrailingNonZero) {
            shouldRoundUp = true;
        } else {
            // Banker's Rounding: exactamente en la mitad, redondea al dígito par más cercano
            shouldRoundUp = lastFigKept % 2 !== 0;
        }
    }

    const factor = Math.pow(10, safeDigits);
    const keptInt = parseInt(keptStr, 10);
    const resultInt = shouldRoundUp ? keptInt + 1 : keptInt;
    const result = (resultInt / factor) * sign;
    return Object.is(result, -0) ? 0 : result;
}

/**
 * Elimina los ceros a la izquierda de un número de item para su visualización.
 * Maneja casos simples ("007" → "7") y con prefijo de texto ("pt. 004" → "pt. 4").
 * No modifica el valor almacenado en BD, solo es para mostrar en pantalla.
 */
export function stripLeadingZeros(itemNum: string | number | null | undefined): string {
    if (itemNum === null || itemNum === undefined) return '';
    const str = String(itemNum).trim();
    if (!str) return str;
    // Si tiene prefijo de texto (ej: "pt. 004", "Pt. 002"), preserva el prefijo
    const match = str.match(/^([a-zA-Z\s.]*?)(\d+)(.*)$/);
    if (match) {
        const prefix = match[1];
        const num = parseInt(match[2], 10);
        const suffix = match[3];
        return `${prefix}${isNaN(num) ? match[2] : num}${suffix}`;
    }
    return str;
}

export function formatCurrency(value: number | string | null | undefined, decimals = 2): string {
    const numericValue = typeof value === 'string' ? parseFloat(value) : value;
    if (numericValue === null || numericValue === undefined || isNaN(numericValue)) {
        return '$0.00';
    }

    // Aplicamos el redondeo específico antes de formatear
    const roundedValue = roundedAmt(numericValue, decimals);
    const absValue = Math.abs(roundedValue);

    const formatted = absValue.toLocaleString('en-US', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

    if (roundedValue < 0) {
        return `(${formatted})`;
    }
    return formatted;
}

export function formatNumber(value: number | string | null | undefined, decimals = 2): string {
    const numericValue = typeof value === 'string' ? parseFloat(value) : value;
    if (numericValue === null || numericValue === undefined || isNaN(numericValue)) {
        return '0.00';
    }
    const roundedValue = roundedAmt(numericValue, decimals);
    return roundedValue.toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    });
}

export function formatPhoneNumber(value: string | null | undefined): string {
    if (!value) return "";
    const phoneNumber = value.replace(/[^\d]/g, "");
    const phoneNumberLength = phoneNumber.length;
    if (phoneNumberLength < 4) return phoneNumber;
    if (phoneNumberLength < 7) {
        return `(${phoneNumber.slice(0, 3)}) ${phoneNumber.slice(3)}`;
    }
    return `(${phoneNumber.slice(0, 3)}) ${phoneNumber.slice(3, 6)}-${phoneNumber.slice(6, 10)}`;
}

/**
 * Formato de fecha estandarizado: mm/dd/yyyy
 */
export function formatDate(date: string | Date | null | undefined): string {
    if (!date) return "N/A";

    let d: Date;
    if (typeof date === 'string') {
        // Manejar formato YYYY-MM-DD directamente para evitar desfases de zona horaria
        if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            const [year, month, day] = date.split("-");
            return `${month}/${day}/${year}`;
        }
        d = new Date(date);
    } else {
        d = date;
    }

    if (isNaN(d.getTime())) return "N/A";

    const month = (d.getMonth() + 1).toString().padStart(2, '0');
    const day = d.getDate().toString().padStart(2, '0');
    const year = d.getFullYear();
    return `${month}/${day}/${year}`;
}

/**
 * Obtiene un valor de localStorage o sessionStorage de forma segura.
 */
export function getLocalStorageItem(key: string): string | null {
    if (typeof window === 'undefined') return null;
    try {
        return localStorage.getItem(key) || sessionStorage.getItem(key);
    } catch (e) {
        console.warn("Storage access denied:", e);
        return null;
    }
}

/**
 * Guarda un valor en localStorage o sessionStorage según la preferencia del usuario de forma segura.
 */
export function setLocalStorageItem(key: string, value: string): void {
    if (typeof window === 'undefined') return;
    try {
        const keepConnected = localStorage.getItem('pact_keep_connected') === 'true';
        if (keepConnected) {
            localStorage.setItem(key, value);
            sessionStorage.removeItem(key);
        } else {
            sessionStorage.setItem(key, value);
            localStorage.removeItem(key);
        }
    } catch (e) {
        console.warn("Storage access denied:", e);
    }
}

/**
 * Formato estandarizado para números de proyecto: AC-XXXXXX
 * cleanSuffix: Si es true, quita las letras A o C finales que se usan internamente
 */
export function formatProjectNumber(value: string | null | undefined, cleanSuffix = false): string {
    if (!value) return "";
    let cleanValue = value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    
    // Si ya tiene el prefijo AC o similares, lo limpia temporalmente para procesar el cuerpo
    if (cleanValue.startsWith("AC")) {
        cleanValue = cleanValue.substring(2);
    }

    if (cleanSuffix) {
        // Quita 'C' o 'A' si están al final (usados para duplicados entre Contratista/ACT)
        if (cleanValue.endsWith("C") || cleanValue.endsWith("A")) {
            cleanValue = cleanValue.substring(0, cleanValue.length - 1);
        }
    }

    return `AC-${cleanValue}`;
}

/**
 * Ordena un arreglo de items de forma natural basándose en item_num.
 * Permite que "2" aparezca antes que "10".
 */
export function sortItemsNaturally(items: any[]): any[] {
    return [...items].sort((a, b) => {
        const numA = (a.item_num || "").toString().replace(/[^0-9]/g, '');
        const numB = (b.item_num || "").toString().replace(/[^0-9]/g, '');
        const parsedA = parseInt(numA || '0');
        const parsedB = parseInt(numB || '0');
        if (parsedA !== parsedB) return parsedA - parsedB;
        return (a.item_num || "").localeCompare(b.item_num || "");
    });
}

/**
 * Elimina duplicados por item_num y ordena de forma natural.
 * Si se encuentran duplicados, se suman las cantidades y montos si existen.
 */
export function uniqueSortItems(items: any[]): any[] {
    const map = new Map<string, any>();
    items.forEach(it => {
        const key = (it.item_num || "").toString().trim();
        if (!key) return;
        if (map.has(key)) {
            const existing = map.get(key);
            // Consolidar cantidades si son numéricas
            if (it.quantity != null) {
                const q1 = parseFloat(existing.quantity) || 0;
                const q2 = parseFloat(it.quantity) || 0;
                existing.quantity = q1 + q2;
            }
            // Consolidar cambios propuestos (específico de CHOs)
            if (it.proposed_change != null) {
                const p1 = parseFloat(existing.proposed_change) || 0;
                const p2 = parseFloat(it.proposed_change) || 0;
                existing.proposed_change = p1 + p2;
            }
            // Consolidar montos (amount) si existen
            if (it.amount != null) {
                const a1 = parseFloat(existing.amount) || 0;
                const a2 = parseFloat(it.amount) || 0;
                existing.amount = a1 + a2;
            }
        } else {
            map.set(key, { ...it });
        }
    });
    return sortItemsNaturally(Array.from(map.values()));
}

/**
 * Formats an item number by removing leading zeros.
 * For example: "002" becomes "2", "02A" becomes "2A", "000" remains "0".
 */
export function formatItemNum(num: string | number | null | undefined): string {
    if (num === null || num === undefined) return '';
    return num.toString().replace(/^0+(?!$)/, '');
}

/**
 * Obtiene el porcentaje de participación federal para un proyecto o item específico.
 * Prioriza la configuración individual del proyecto.
 */
export function getFederalSharePct(project: any, item?: any): number {
    // 1. Si el item tiene un porcentaje explícito en un campo numérico
    if (item && item.federal_share_pct != null) {
        const val = parseFloat(item.federal_share_pct);
        if (!isNaN(val)) return val;
    }
    
    // 2. Analizar el fund_source del ítem (ej: "FHWA:100%", "ACT:100%", "FHWA:80%")
    if (item && item.fund_source) {
        const source = item.fund_source.trim().toUpperCase();
        
        // Si el fondo es puramente estatal
        if (source.includes("ACT") && (source.includes("100") || !source.includes("FHWA"))) {
            return 0;
        }

        // Buscar un porcentaje explícito en el string (ej: "80%", "80.25%", "100%")
        const match = source.match(/(\d+(\.\d+)?)\s*%/);
        if (match) {
            return parseFloat(match[1]);
        }

        // Si solo dice FHWA sin porcentaje, usamos el valor del proyecto o el estándar
        if (source.includes("FHWA")) {
             const projPct = project?.federal_share_pct != null ? parseFloat(project.federal_share_pct) : 80.25;
             return isNaN(projPct) ? 80.25 : projPct;
        }
    }

    // 3. Porcentaje del proyecto como base si no hay información en el ítem
    if (project && project.federal_share_pct != null) {
        const projPct = parseFloat(project.federal_share_pct);
        if (!isNaN(projPct)) return projPct;
    }

    return 80.25;
}

/**
 * Genera el nombre del archivo del reporte siguiendo el formato: ACXXXXXX-YYMM-RRRRRRRR
 * @param projectNum Número del proyecto (ej: AC-123456)
 * @param reportName Nombre del reporte (ej: ROA, ACT-117C)
 */
export function getReportFileName(projectNum: string, reportName: string): string {
    const cleanNum = (projectNum || "").replace(/[^0-9]/g, '');
    const cleanReportName = (reportName || "").replace(/\s+/g, '_').toUpperCase();
    return `AC-${cleanNum}-${cleanReportName}`;
}

export function formatQuantity(value: number | string | null | undefined): string {
    const numericValue = typeof value === 'string' ? parseFloat(value) : value;
    if (numericValue === null || numericValue === undefined || isNaN(numericValue)) return '-';
    if (numericValue === 0) return '0.00';
    const formatted = Math.abs(numericValue).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
    return numericValue < 0 ? `(${formatted})` : formatted;
}

/**
 * Normaliza las fuentes de fondos para evitar grupos duplicados causados por inconsistencias de tipeo.
 * Ej: "ACT 100%" y "ACT: 100%" y "ACT:100%" se normalizan a "ACT:100%"
 */
export function normalizeFundSource(source: string | null | undefined): string {
    if (!source) return "N/A";
    const cleaned = source.trim().toUpperCase();
    if (cleaned === "ACT 100%" || cleaned === "ACT:100%" || cleaned === "ACT: 100%") {
        return "ACT:100%";
    }
    if (cleaned === "FHWA 100%" || cleaned === "FHWA:100%" || cleaned === "FHWA: 100%") {
        return "FHWA:100%";
    }
    if (cleaned === "FHWA 80.25" || cleaned === "FHWA:80.25" || cleaned === "FHWA: 80.25" || cleaned === "FHWA:80.25%") {
        return "FHWA:80.25";
    }
    return source.trim();
}


export type SortDirection = 'asc' | 'desc';

/**
 * Compara dos filas de partidas por cualquier columna para ordenación ascendente/descendente.
 */
export function compareItemsByColumn(
    a: any,
    b: any,
    column: string,
    direction: SortDirection = 'asc',
    customExtractors?: Record<string, (item: any) => any>
): number {
    let valA: any;
    let valB: any;

    if (customExtractors && customExtractors[column]) {
        valA = customExtractors[column](a);
        valB = customExtractors[column](b);
    } else {
        valA = a?.[column];
        valB = b?.[column];
    }

    if (valA === undefined || valA === null) valA = '';
    if (valB === undefined || valB === null) valB = '';

    let comparison = 0;

    // Si es item_num o similar, usar orden natural numérico
    if (column === 'item_num' || column === 'item' || column === 'partida') {
        const numA = (valA || '').toString().replace(/[^0-9]/g, '');
        const numB = (valB || '').toString().replace(/[^0-9]/g, '');
        const parsedA = parseInt(numA || '0', 10);
        const parsedB = parseInt(numB || '0', 10);
        if (parsedA !== parsedB) {
            comparison = parsedA - parsedB;
        } else {
            comparison = (valA || '').toString().localeCompare((valB || '').toString(), undefined, { numeric: true, sensitivity: 'base' });
        }
    } else if (typeof valA === 'boolean' || typeof valB === 'boolean') {
        comparison = (valA === valB) ? 0 : valA ? -1 : 1;
    } else if (typeof valA === 'number' || typeof valB === 'number' || (!isNaN(Number(valA)) && !isNaN(Number(valB)) && valA !== '' && valB !== '')) {
        const numA = Number(valA);
        const numB = Number(valB);
        comparison = numA - numB;
    } else {
        comparison = (valA || '').toString().localeCompare((valB || '').toString(), undefined, { numeric: true, sensitivity: 'base' });
    }

    return direction === 'asc' ? comparison : -comparison;
}

export interface MosItemBalance {
    balance: number;
    qty: number;
    mosPU: number;
}

/**
 * Normaliza un número de partida para emparejar referencias entre contrato y certificaciones.
 */
export function normalizeItemNumKey(itemNum: unknown): string {
    if (itemNum === null || itemNum === undefined) return '';
    const trimmed = String(itemNum).trim().toUpperCase();
    if (!trimmed) return '';
    return trimmed.replace(/^0+/, '') || '0';
}

/**
 * Calcula el balance pendiente de Material on Site (MOS) por partida a partir de las certificaciones.
 * Sigue la misma lógica secuencial (adiciones y deducciones) usada en el resumen del proyecto.
 */
export function computeMosBalancesByItem(
    certs: any[],
    contractItems: any[] = []
): Record<string, MosItemBalance> {
    if (!Array.isArray(certs) || certs.length === 0) return {};

    const orderedCerts = [...certs]
        .filter((c) => c && !c.excluded)
        .sort((a, b) => (Number(a.cert_num) || 0) - (Number(b.cert_num) || 0));

    const getCertItems = (cert: any): any[] => {
        if (Array.isArray(cert?.items)) return cert.items;
        if (Array.isArray(cert?.items?.list)) return cert.items.list;
        return [];
    };

    const baseUnitPriceByNorm = new Map<string, number>();
    contractItems.forEach((it) => {
        const key = normalizeItemNumKey(it?.item_num);
        if (key && !baseUnitPriceByNorm.has(key)) {
            baseUnitPriceByNorm.set(key, parseFloat(it?.unit_price) || 0);
        }
    });

    const getInvoicePU = (normNum: string, currentCertIdx: number): number => {
        for (let i = currentCertIdx; i >= 0; i--) {
            const its = getCertItems(orderedCerts[i]);
            const match = its.find(
                (itx: any) =>
                    normalizeItemNumKey(itx?.item_num) === normNum &&
                    itx?.has_material_on_site &&
                    parseFloat(itx?.mos_unit_price) > 0
            );
            if (match) return parseFloat(match.mos_unit_price);
        }
        return 0;
    };

    const perItemBalance = new Map<string, number>();
    const lastMosPU = new Map<string, number>();

    orderedCerts.forEach((cert, cIdx) => {
        const certItems = getCertItems(cert);
        certItems.forEach((item: any) => {
            const normNum = normalizeItemNumKey(item?.item_num);
            if (!normNum) return;

            const workQty = parseFloat(item.quantity) || 0;
            const manualDeductionQty = parseFloat(item.qty_from_mos) || 0;
            const hasAddition =
                !!item.has_material_on_site ||
                (item.mos_invoice_total && parseFloat(item.mos_invoice_total) > 0);

            const currentBalance = perItemBalance.get(normNum) || 0;
            const mosPU = getInvoicePU(normNum, cIdx);
            if (mosPU > 0) lastMosPU.set(normNum, mosPU);

            const up = baseUnitPriceByNorm.has(normNum)
                ? baseUnitPriceByNorm.get(normNum)!
                : parseFloat(item.unit_price) || 0;
            const price = mosPU > 0 ? mosPU : up;

            const additionCostThisCert = hasAddition ? parseFloat(item.mos_invoice_total) || 0 : 0;
            const balanceForDeduction = currentBalance + additionCostThisCert;

            let deductionQty = 0;
            if (balanceForDeduction > 0.01) {
                const availableQty = balanceForDeduction / (price || 1);
                if (manualDeductionQty > 0) {
                    deductionQty = Math.min(manualDeductionQty, availableQty);
                } else if (workQty > 0) {
                    deductionQty = Math.min(workQty, availableQty);
                }
            }

            let nextBalance = currentBalance;
            if (hasAddition) {
                nextBalance = roundedAmt(nextBalance + additionCostThisCert, 2);
            }
            if (deductionQty > 0) {
                const deductionCost = roundedAmt(deductionQty * price, 2);
                nextBalance = Math.max(0, roundedAmt(nextBalance - deductionCost, 2));
            }
            perItemBalance.set(normNum, nextBalance);
        });
    });

    const result: Record<string, MosItemBalance> = {};
    perItemBalance.forEach((balance, normNum) => {
        if (balance > 0.01) {
            const mosPU = lastMosPU.get(normNum) || 0;
            const effectivePU = mosPU > 0 ? mosPU : baseUnitPriceByNorm.get(normNum) || 0;
            const qty = effectivePU > 0 ? balance / effectivePU : 0;
            result[normNum] = { balance, qty, mosPU };
        }
    });

    return result;
}
