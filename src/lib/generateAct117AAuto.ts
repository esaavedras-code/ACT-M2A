import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { supabase } from './supabase';
import { ACT117A_TEMPLATE_BASE64 } from './act117aTemplate';

// ─── Tipos Públicos ──────────────────────────────────────────────────────────

export interface Act117ARecord {
    itemNumber: string;
    itemName?: string;
    specCode?: string;
    recordNo: string;
    inspector: string;
    inspectionDate: string; // MM/DD/YYYY
    quantityApproved: number;
    quantityRawText?: string;
    unitPrice?: number;
    workPerformed?: string;
    itemUnit?: string;
    rowIndex?: number;
}

export interface Act117AItemGroup {
    itemNumber: string;
    displayItemNumber: string;
    itemName: string;
    itemUnit: string;
    unitPrice: number;
    records: Act117ARecord[];
    allRecordsCount: number;
    totalQuantity: number;
    totalAmount: number;
    sheetsCount: number;
}

export interface Act117AValidationCheck {
    id: string;
    label: string;
    passed: boolean;
    detail?: string;
}

export interface Act117ASummary {
    certNumber: string;
    certDate: string; // MM/DD/YYYY
    workPerformedPeriod: string;
    projectName: string;
    projectNumber: string;
    contractor: string;
    itemsFound: number;
    itemsProcessed: number;
    itemsOmittedZero: number;
    omittedItemNumbers: string[];
    totalSheets: number;
    totalAmount: number;
    status: 'Completado' | 'Error de validación';
    validations: Act117AValidationCheck[];
}

export interface ProjectCatalogContext {
    projectName?: string;
    projectNumber?: string;
    contractor?: string;
    contractItems?: Array<{
        item_num?: string;
        specification?: string;
        description?: string;
        unit?: string;
        unit_price?: number | string;
    }>;
}

export interface ParsedAct117AExcel {
    projectName: string;
    projectNumber: string;
    contractor: string;
    workPerformedPeriod: string;
    certDate: string; // MM/DD/YYYY
    records: Act117ARecord[];
    allItemNumbers: string[];
    detectedColumns: string[];
    formatType: 'dar_blocks' | 'tabular';
}

export interface GenerateAct117AAutoResult {
    excelBlob: Blob;
    pdfBlob?: Blob;
    excelFileName: string;
    pdfFileName: string;
    summary: Act117ASummary;
    processedItems: Act117AItemGroup[];
}

// ─── Constantes de la Plantilla Oficial ACT-117A ─────────────────────────────

const TEMPLATE_CELLS = {
    PROJECT_NAME: 'K6',   // K6:AE6
    PROJECT_NUM:  'K7',   // K7:AG7
    CONTRACTOR:   'K8',   // K8:AG8
    ITEM_NO:      'AO6',  // AO6:AV6
    UNIT_PRICE:   'AO7',  // AO7:AV7
    ITEM_DESC:    'AR8',  // AR8:BN8
    ITEM_UNIT:    'BG6',  // BG6:BN6
    CERT_NUM:     'BW6',  // BW6:CB6
    CERT_DATE:    'BW7',  // BW7:CB7
    PAGE_NUM:     'AV39', // AV39:AW39
    TOTAL_PAGES:  'AZ39', // AZ39:BA39
} as const;

const DATA_ROW_START = 13;
const DATA_ROW_END = 27;
const MAX_ROWS_PER_SHEET = DATA_ROW_END - DATA_ROW_START + 1; // 15
const PRINT_AREA_RANGE = 'A1:CB39';

// Anchos efectivos de texto (en caracteres Arial 9pt aprox.) para cada celda combinada
const CHAR_WIDTH_LIMITS = {
    PROJECT_NAME: 33, // K6:AE6 (21 cols * 1.66)
    PROJECT_NUM: 36,  // K7:AG7 (23 cols * 1.66)
    CONTRACTOR: 36,   // K8:AG8 (23 cols * 1.66)
    ITEM_DESC: 37,    // AR8:BN8 (23 cols * 1.66)
    LOCATION: 38,     // C13:AA27 (25 cols * 1.66)
    CALCULATIONS: 43, // AB13:BC27 (28 cols * 1.66)
} as const;

// ─── Utilidades de Redondeo, Fechas y Texto ──────────────────────────────────

/**
 * Redondeo decimal convencional a `decimals` decimales (half-up para positivos).
 */
export function roundConventional(value: number, decimals: number = 2): number {
    if (!isFinite(value)) return 0;
    const factor = Math.pow(10, decimals);
    const sign = value < 0 ? -1 : 1;
    const abs = Math.abs(value);
    // Ajuste ligero por representación binaria IEEE-754 (ej. 6118.125)
    return (Math.round(abs * factor + 1e-9) / factor) * sign;
}

/**
 * Preserva la cantidad de decimales significativos de un número dado.
 */
export function countSignificantDecimals(val: number): number {
    if (!isFinite(val)) return 0;
    const s = String(val);
    if (s.includes('e-') || s.includes('E-')) {
        const [, exp] = s.toLowerCase().split('e-');
        return Math.min(8, parseInt(exp, 10) || 2);
    }
    const dot = s.indexOf('.');
    if (dot === -1) return 0;
    return Math.min(8, s.length - dot - 1);
}

/**
 * Genera formato numérico de Excel que no oculta ni redondea decimales reales.
 */
export function buildQtyNumFmt(val: number): string {
    const dec = countSignificantDecimals(val);
    if (dec <= 0) return '#,##0';
    return `#,##0.${'0'.repeat(dec)}`;
}

const MONTH_MAP: Record<string, number> = {
    jan: 1, january: 1, ene: 1, enero: 1,
    feb: 2, february: 2, febrero: 2,
    mar: 3, march: 3, marzo: 3,
    apr: 4, april: 4, abr: 4, abril: 4,
    may: 5, mayo: 5,
    jun: 6, june: 6, junio: 6,
    jul: 7, july: 7, julio: 7,
    aug: 8, august: 8, ago: 8, agosto: 8,
    sep: 9, sept: 9, september: 9, septiembre: 9, setiembre: 9,
    oct: 10, october: 10, octubre: 10,
    nov: 11, november: 11, noviembre: 11,
    dec: 12, december: 12, dic: 12, diciembre: 12,
};

interface SimpleDate {
    year: number;
    month: number;
    day: number;
}

function formatSimpleDate(d: SimpleDate): string {
    const mm = String(d.month).padStart(2, '0');
    const dd = String(d.day).padStart(2, '0');
    const yyyy = String(d.year).padStart(4, '0');
    return `${mm}/${dd}/${yyyy}`;
}

function normalizeYear(y: number): number {
    if (y < 100) return y >= 70 ? 1900 + y : 2000 + y;
    return y;
}

function isValidSimpleDate(y: number, m: number, d: number): boolean {
    return y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31;
}

/**
 * Parsea un valor de fecha (serial numérico de Excel, texto US, texto ISO, o mes en texto)
 * sin sufrir desfases de zona horaria.
 */
export function parseExcelDateValue(raw: unknown): string | null {
    if (raw === null || raw === undefined || raw === '') return null;

    if (raw instanceof Date && !isNaN(raw.getTime())) {
        return formatSimpleDate({
            year: raw.getUTCFullYear(),
            month: raw.getUTCMonth() + 1,
            day: raw.getUTCDate(),
        });
    }

    if (typeof raw === 'number' && isFinite(raw) && raw > 1000 && raw < 200000) {
        const parsed = XLSX.SSF.parse_date_code(raw);
        if (parsed && isValidSimpleDate(parsed.y, parsed.m, parsed.d)) {
            return formatSimpleDate({ year: parsed.y, month: parsed.m, day: parsed.d });
        }
    }

    const str = String(raw).trim();
    if (!str) return null;

    // 1. ISO: YYYY-MM-DD
    const mIso = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
    if (mIso) {
        const y = parseInt(mIso[1], 10);
        const m = parseInt(mIso[2], 10);
        const d = parseInt(mIso[3], 10);
        if (isValidSimpleDate(y, m, d)) return formatSimpleDate({ year: y, month: m, day: d });
    }

    // 2. US / Numeric: MM/DD/YYYY o MM/DD/YY (o DD/MM/YYYY si primer número > 12)
    const mNum = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
    if (mNum) {
        const a = parseInt(mNum[1], 10);
        const b = parseInt(mNum[2], 10);
        const y = normalizeYear(parseInt(mNum[3], 10));
        let month = a;
        let day = b;
        if (a > 12 && b <= 12) {
            day = a;
            month = b;
        }
        if (isValidSimpleDate(y, month, day)) return formatSimpleDate({ year: y, month, day });
    }

    // 3. Mes en texto: "Nov 4, 2026" o "December 15, 2026"
    const mMonthFirst = str.match(/^([A-Za-zÀ-ÿ]+)\.?\s+(\d{1,2}),?\s+(\d{2,4})$/);
    if (mMonthFirst) {
        const m = MONTH_MAP[mMonthFirst[1].toLowerCase()];
        const d = parseInt(mMonthFirst[2], 10);
        const y = normalizeYear(parseInt(mMonthFirst[3], 10));
        if (m && isValidSimpleDate(y, m, d)) return formatSimpleDate({ year: y, month: m, day: d });
    }

    // 4. Día primero: "15 December 2026" o "15 de diciembre de 2026"
    const mDayFirst = str.match(/^(\d{1,2})\s+(?:de\s+)?([A-Za-zÀ-ÿ]+)\.?,?\s+(?:de\s+)?(\d{2,4})$/i);
    if (mDayFirst) {
        const d = parseInt(mDayFirst[1], 10);
        const m = MONTH_MAP[mDayFirst[2].toLowerCase()];
        const y = normalizeYear(parseInt(mDayFirst[3], 10));
        if (m && isValidSimpleDate(y, m, d)) return formatSimpleDate({ year: y, month: m, day: d });
    }

    return null;
}

/**
 * Extrae la fecha FINAL de un período de Work Performed, por ejemplo:
 * - "December 1, 2026 to December 15, 2026" -> "12/15/2026"
 * - "11/1/26 to 11/30/26" -> "11/30/2026"
 * - "01/12/2026 - 15/12/2026" -> última fecha
 */
export function extractPeriodEndDate(text: string): string | null {
    if (!text) return null;
    const clean = String(text).replace(/\s+/g, ' ').trim();
    if (!clean) return null;

    // Buscar todas las fechas reconocibles dentro de la cadena y tomar la última
    const dateTokenRegex = /(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}|[A-Za-zÀ-ÿ]+\.?\s+\d{1,2},?\s+\d{2,4}|\d{1,2}\s+(?:de\s+)?[A-Za-zÀ-ÿ]+\.?,?\s+(?:de\s+)?\d{2,4})/gi;
    const matches = clean.match(dateTokenRegex);
    if (matches && matches.length > 0) {
        for (let i = matches.length - 1; i >= 0; i--) {
            const parsed = parseExcelDateValue(matches[i]);
            if (parsed) return parsed;
        }
    }

    return parseExcelDateValue(clean);
}

/**
 * Simula word-wrap real (respetando palabras completas) y devuelve la cantidad de líneas necesarias.
 */
export function countWrappedLines(text: string, maxCharsPerLine: number): number {
    if (!text || !text.trim()) return 1;
    const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
    let lines = 0;

    for (const para of paragraphs) {
        const trimmed = para.trim();
        if (!trimmed) {
            lines += 1;
            continue;
        }
        const words = trimmed.split(/\s+/);
        let currentLen = 0;
        let paraLines = 1;

        for (const word of words) {
            if (word.length > maxCharsPerLine) {
                if (currentLen > 0) {
                    paraLines += 1;
                    currentLen = 0;
                }
                const extra = Math.ceil(word.length / maxCharsPerLine) - 1;
                paraLines += extra;
                currentLen = word.length % maxCharsPerLine || maxCharsPerLine;
            } else if (currentLen === 0) {
                currentLen = word.length;
            } else if (currentLen + 1 + word.length <= maxCharsPerLine) {
                currentLen += 1 + word.length;
            } else {
                paraLines += 1;
                currentLen = word.length;
            }
        }
        lines += paraLines;
    }

    return Math.max(1, lines);
}

export function calculateRowHeightForTexts(
    entries: Array<{ text: string; maxChars: number }>,
    minHeight: number = 22,
    lineHeightPt: number = 14.5,
    paddingPt: number = 8
): number {
    let maxLines = 1;
    for (const entry of entries) {
        const lines = countWrappedLines(entry.text, entry.maxChars);
        if (lines > maxLines) maxLines = lines;
    }
    if (maxLines <= 1) return minHeight;
    return Math.max(minHeight, Math.ceil(maxLines * lineHeightPt + paddingPt));
}

// ─── Normalización de Encabezados e Ítems ────────────────────────────────────

function normHeader(raw: unknown): string {
    return String(raw ?? '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '');
}

function parseNumericCell(raw: unknown): number | null {
    if (raw === null || raw === undefined || raw === '') return null;
    if (typeof raw === 'number') return isFinite(raw) ? raw : null;
    const cleaned = String(raw).replace(/[$,\s]/g, '').trim();
    if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
    const num = parseFloat(cleaned);
    return isFinite(num) ? num : null;
}

export function normalizeItemKey(raw: string): string {
    if (!raw) return '';
    let s = String(raw)
        .toLowerCase()
        .replace(/^(?:item|partida)[\s\.\-_:]*/i, '')
        .replace(/\.+$/, '')
        .trim();

    // Si es numérico con decimales tipo "040.1" o "095.0" o "002."
    const mNum = s.match(/^0*(\d+)(?:\.(\d+))?$/);
    if (mNum) {
        const intPart = mNum[1];
        const decPart = mNum[2];
        if (!decPart || /^0+$/.test(decPart)) {
            return intPart;
        }
        return `${intPart}.${decPart.replace(/0+$/, '')}`;
    }

    return s.replace(/[\s_\-\.\(\)\/]/g, '').replace(/^0+/, '');
}

export function formatDisplayItemNumber(raw: string): string {
    const trimmed = String(raw || '').trim().replace(/\.+$/, '');
    // Quitar ceros a la izquierda en la parte entera: "002" -> "2", "040.1" -> "40.1", "095.0" -> "95.0" o "95"
    const m = trimmed.match(/^0*(\d+)(?:\.(\d+))?$/);
    if (m) {
        const intPart = m[1];
        const decPart = m[2];
        if (!decPart || /^0+$/.test(decPart)) return intPart;
        return `${intPart}.${decPart}`;
    }
    return trimmed;
}

function findContractItemInCatalog(
    itemNumber: string,
    specCode: string | undefined,
    catalog: ProjectCatalogContext['contractItems']
) {
    if (!catalog || catalog.length === 0) return null;
    const targetKey = normalizeItemKey(itemNumber);
    const targetSpec = normalizeItemKey(specCode || '');

    // 1. Coincidencia exacta por item_num normalizado
    let found = catalog.find(it => normalizeItemKey(String(it.item_num || '')) === targetKey);
    if (found) return found;

    // 2. Coincidencia exacta por specification
    if (targetSpec) {
        found = catalog.find(it => normalizeItemKey(String(it.specification || '')) === targetSpec);
        if (found) return found;
    }
    found = catalog.find(it => normalizeItemKey(String(it.specification || '')) === targetKey);
    if (found) return found;

    return null;
}

// ─── Parser de Excel (DAR por bloques + Formato Tabular) ────────────────────

interface ColumnMapping {
    itemNumber?: number;
    itemName?: number;
    itemUnit?: number;
    workPerformed?: number;
    inspectionDate?: number;
    recordNo?: number;
    inspector?: number;
    quantityApproved?: number;
    unitPrice?: number;
    projectName?: number;
    projectNumber?: number;
    contractor?: number;
}

function classifyHeaderCell(rawHeader: unknown): keyof ColumnMapping | null {
    const norm = normHeader(rawHeader);
    if (!norm) return null;

    if (norm === 'itemnumber' || norm === 'itemno' || norm === 'itemnum' || norm === 'item' || norm === 'partida' || norm === 'numerodepartida' || norm === 'nopartida') {
        return 'itemNumber';
    }
    if (norm === 'itemname' || norm === 'itemdescription' || norm === 'description' || norm === 'descripcion' || norm === 'descripcionpartida') {
        return 'itemName';
    }
    if (norm === 'unit' || norm === 'itemunit' || norm === 'unidad') {
        return 'itemUnit';
    }
    if (norm.includes('workperformed') || norm.includes('workperfomed') || norm === 'period' || norm === 'periodo' || norm.includes('trabajorealizado')) {
        return 'workPerformed';
    }
    if (norm.includes('inspectiondate') || norm === 'inspdate' || norm === 'fechainspeccion' || norm === 'fechadeinspeccion' || norm === 'date' || norm === 'fecha') {
        return 'inspectionDate';
    }
    if (norm.includes('recordno') || norm === 'recordnumber' || norm === 'record' || norm === 'noregistro' || norm === 'registro') {
        return 'recordNo';
    }
    if (norm === 'inspector' || norm === 'inspectorname' || norm === 'nombreinspector') {
        return 'inspector';
    }
    if (
        norm.includes('quantityverifiedandapproved') ||
        norm.includes('qtyverifiedandapproved') ||
        norm.includes('verifiedandapproved') ||
        norm.includes('verifiedapproved') ||
        norm === 'quantityapproved' ||
        norm === 'qtyapproved' ||
        norm === 'approvedquantity' ||
        norm === 'approvedqty' ||
        norm === 'cantidadaprobada' ||
        norm === 'cantidadverificadayaprobada'
    ) {
        return 'quantityApproved';
    }
    if (norm === 'unitprice' || norm === 'preciounitario' || norm === 'precio') {
        return 'unitPrice';
    }
    if (norm === 'projectname' || norm === 'nombredelproyecto' || norm === 'nombreproyecto') {
        return 'projectName';
    }
    if (norm === 'projectnumber' || norm === 'acnumber' || norm === 'projectno' || norm === 'numeroproyecto') {
        return 'projectNumber';
    }
    if (norm === 'contractor' || norm === 'contratista') {
        return 'contractor';
    }

    return null;
}

function isSummaryOrTotalRow(row: unknown[], recordColIdx?: number): boolean {
    if (!row || row.length === 0) return true;
    const nonEmpty = row.filter(c => String(c ?? '').trim() !== '');
    if (nonEmpty.length === 0) return true;

    if (recordColIdx !== undefined) {
        const recVal = String(row[recordColIdx] ?? '').trim();
        if (!recVal) return true;
    }

    const joined = row.map(c => String(c ?? '').toLowerCase().trim()).join(' ');
    if (/\b(total|subtotal|sub-total|grand total|gran total)\b/i.test(joined)) {
        // Evitar falsos positivos si el nombre de la partida contiene algo raro (pero normalmente Total aparece solo)
        const firstNonEmpty = String(nonEmpty[0] ?? '').toLowerCase().trim();
        if (/^(total|subtotal|sub-total|grand total|gran total)/.test(firstNonEmpty)) return true;
    }
    return false;
}

function extractGeneralMetadataFromMatrix(matrix: unknown[][]) {
    let projectName = '';
    let projectNumber = '';
    let contractor = '';
    let workPerformedPeriod = '';
    let certDate = '';

    for (let r = 0; r < Math.min(matrix.length, 25); r++) {
        const row = matrix[r];
        if (!row) continue;

        // Evitar confundir una fila de encabezados de tabla tabular con metadatos generales
        let tableHeaderHits = 0;
        for (const cell of row) {
            if (classifyHeaderCell(cell) !== null) tableHeaderHits++;
        }
        if (tableHeaderHits >= 3) continue;

        for (let c = 0; c < row.length; c++) {
            const raw = row[c];
            const str = String(raw ?? '').trim();
            if (!str) continue;
            const norm = normHeader(str);

            // Project Name
            if (!projectName && (norm.startsWith('projectname') || norm.startsWith('nombreproyecto') || norm.startsWith('nombredelproyecto'))) {
                const inline = str.replace(/^(?:project\s*name|nombre\s*(?:del\s*)?proyecto)\s*[:\-]?\s*/i, '').trim();
                if (inline && inline.length > 2) {
                    projectName = inline;
                } else {
                    for (let nc = c + 1; nc < row.length; nc++) {
                        const nv = String(row[nc] ?? '').trim();
                        if (nv) {
                            projectName = nv;
                            break;
                        }
                    }
                }
            }

            // AC Number / Project Number
            if (!projectNumber && (norm.startsWith('acnumber') || norm.startsWith('projectnumber') || norm.startsWith('projectno'))) {
                const inline = str.replace(/^(?:ac\s*number|project\s*(?:number|no\.?))\s*[:\-]?\s*/i, '').trim();
                if (inline) {
                    projectNumber = inline;
                } else {
                    for (let nc = c + 1; nc < row.length; nc++) {
                        const nv = String(row[nc] ?? '').trim();
                        if (nv) {
                            projectNumber = nv;
                            break;
                        }
                    }
                }
            }

            // Contractor
            if (!contractor && (norm.startsWith('contractor') || norm.startsWith('contratista'))) {
                const inline = str.replace(/^(?:contractor|contratista)\s*[:\-]?\s*/i, '').trim();
                if (inline) {
                    contractor = inline;
                } else {
                    for (let nc = c + 1; nc < row.length; nc++) {
                        const nv = String(row[nc] ?? '').trim();
                        if (nv) {
                            contractor = nv;
                            break;
                        }
                    }
                }
            }

            // Work Performed period (tolerando typo "Work Perfomed during the period from ...")
            if (!certDate && (norm.includes('workperformed') || norm.includes('workperfomed') || norm.includes('duringtheperiod'))) {
                // Reunir textos no vacíos de la misma fila desde c en adelante
                const rowTailParts: string[] = [];
                for (let nc = c; nc < row.length; nc++) {
                    const cellVal = row[nc];
                    if (cellVal === null || cellVal === undefined || cellVal === '') continue;
                    const parsedD = parseExcelDateValue(cellVal);
                    if (parsedD) {
                        rowTailParts.push(parsedD);
                    } else {
                        rowTailParts.push(String(cellVal).trim());
                    }
                }
                const combinedPeriod = rowTailParts.join(' ');
                const endD = extractPeriodEndDate(combinedPeriod);
                if (endD) {
                    workPerformedPeriod = combinedPeriod;
                    certDate = endD;
                }
            }
        }
    }

    return { projectName, projectNumber, contractor, workPerformedPeriod, certDate };
}

/**
 * Parsea un archivo Excel (.xlsx / .xls) y valida las columnas/campos requeridos.
 */
export async function parseAct117ASourceExcel(
    fileOrBuffer: File | ArrayBuffer
): Promise<ParsedAct117AExcel> {
    let rawBuffer: ArrayBuffer;
    if (fileOrBuffer instanceof File) {
        const lower = fileOrBuffer.name.toLowerCase();
        if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls')) {
            throw new Error('El archivo seleccionado no es un Excel válido (.xlsx o .xls).');
        }
        rawBuffer = await fileOrBuffer.arrayBuffer();
    } else {
        rawBuffer = fileOrBuffer;
    }

    const headerBytes = new Uint8Array(rawBuffer.slice(0, 5));
    const headerStr = String.fromCharCode(...Array.from(headerBytes));
    if (headerStr.startsWith('%PDF')) {
        throw new Error('El archivo seleccionado es un PDF. Por favor selecciona un archivo Excel válido (.xlsx o .xls).');
    }

    const wb = XLSX.read(rawBuffer, { type: 'array', cellDates: false });
    if (!wb.SheetNames || wb.SheetNames.length === 0) {
        throw new Error('El archivo Excel no contiene hojas válidas.');
    }

    let projectName = '';
    let projectNumber = '';
    let contractor = '';
    let workPerformedPeriod = '';
    let certDate = '';
    const records: Act117ARecord[] = [];
    const allItemNumbersSet = new Set<string>();
    const detectedColumnsSet = new Set<string>();
    let detectedFormatType: 'dar_blocks' | 'tabular' = 'tabular';

    // Flags globales de columnas detectadas
    let sawItemNumber = false;
    let sawWorkPerformed = false;
    let sawInspectionDate = false;
    let sawRecordNo = false;
    let sawInspector = false;
    let sawQuantityApproved = false;

    for (const sheetName of wb.SheetNames) {
        const sheet = wb.Sheets[sheetName];
        if (!sheet) continue;

        const matrix: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });
        if (!matrix || matrix.length === 0) continue;

        const meta = extractGeneralMetadataFromMatrix(matrix);
        if (meta.projectName && !projectName) projectName = meta.projectName;
        if (meta.projectNumber && !projectNumber) projectNumber = meta.projectNumber;
        if (meta.contractor && !contractor) contractor = meta.contractor;
        if (meta.workPerformedPeriod && !workPerformedPeriod) workPerformedPeriod = meta.workPerformedPeriod;
        if (meta.certDate && !certDate) {
            certDate = meta.certDate;
            sawWorkPerformed = true;
            detectedColumnsSet.add('Work Performed');
        }

        // Determinar si es formato bloques DAR ("Item Number:") o formato tabular
        const isBlockSheet = matrix.some(row =>
            row && row.some(c => {
                const n = normHeader(c);
                return n === 'itemnumber' || String(c ?? '').toLowerCase().includes('item number:');
            })
        );

        // Revisar si tiene bloque por fila (DAR) vs cabecera tabular
        // Si "Item Number" está en una fila que también tiene "Record No" o "Inspector" o "Quantity Verified", entonces es TABULAR.
        let headerRowIdxTabular = -1;
        let tabularMapping: ColumnMapping = {};

        for (let r = 0; r < Math.min(matrix.length, 40); r++) {
            const row = matrix[r];
            if (!row) continue;
            const tempMap: ColumnMapping = {};
            let matchCount = 0;
            row.forEach((cell, idx) => {
                const cls = classifyHeaderCell(cell);
                if (cls && tempMap[cls] === undefined) {
                    tempMap[cls] = idx;
                    matchCount++;
                }
            });

            // Si la fila contiene encabezados de tabla (al menos Record No o Quantity Approved o Item Number junto con otro campo de tabla)
            const hasTableCols =
                (tempMap.itemNumber !== undefined && (tempMap.recordNo !== undefined || tempMap.quantityApproved !== undefined || tempMap.inspector !== undefined)) ||
                (tempMap.recordNo !== undefined && tempMap.quantityApproved !== undefined);

            if (hasTableCols && matchCount >= 3) {
                if (tempMap.itemNumber !== undefined) {
                    headerRowIdxTabular = r;
                    tabularMapping = tempMap;
                    break;
                }
            }
        }

        if (headerRowIdxTabular !== -1) {
            // ── MODO TABULAR ─────────────────────────────────────────────────
            detectedFormatType = 'tabular';
            if (tabularMapping.itemNumber !== undefined) { sawItemNumber = true; detectedColumnsSet.add('Item Number'); }
            if (tabularMapping.workPerformed !== undefined) { sawWorkPerformed = true; detectedColumnsSet.add('Work Performed'); }
            if (tabularMapping.inspectionDate !== undefined) { sawInspectionDate = true; detectedColumnsSet.add('Inspection Date'); }
            if (tabularMapping.recordNo !== undefined) { sawRecordNo = true; detectedColumnsSet.add('Record No.'); }
            if (tabularMapping.inspector !== undefined) { sawInspector = true; detectedColumnsSet.add('Inspector'); }
            if (tabularMapping.quantityApproved !== undefined) { sawQuantityApproved = true; detectedColumnsSet.add('Quantity Verified and Approved'); }
            if (tabularMapping.unitPrice !== undefined) { detectedColumnsSet.add('Unit Price'); }

            for (let r = headerRowIdxTabular + 1; r < matrix.length; r++) {
                const row = matrix[r];
                if (isSummaryOrTotalRow(row, tabularMapping.recordNo)) continue;

                const itemNumber = tabularMapping.itemNumber !== undefined
                    ? String(row[tabularMapping.itemNumber] ?? '').trim()
                    : '';
                if (!itemNumber) continue;

                allItemNumbersSet.add(itemNumber);

                const workPerfVal = tabularMapping.workPerformed !== undefined
                    ? String(row[tabularMapping.workPerformed] ?? '').trim()
                    : '';
                if (workPerfVal) {
                    if (!workPerformedPeriod) workPerformedPeriod = workPerfVal;
                    const endD = extractPeriodEndDate(workPerfVal);
                    if (endD) certDate = endD;
                }

                const qtyVal = tabularMapping.quantityApproved !== undefined
                    ? parseNumericCell(row[tabularMapping.quantityApproved])
                    : null;
                if (qtyVal === null) continue;

                const inspDateStr = tabularMapping.inspectionDate !== undefined
                    ? (parseExcelDateValue(row[tabularMapping.inspectionDate]) || String(row[tabularMapping.inspectionDate] ?? '').trim())
                    : '';

                const recordNoStr = tabularMapping.recordNo !== undefined
                    ? String(row[tabularMapping.recordNo] ?? '').trim()
                    : '';

                const inspectorStr = tabularMapping.inspector !== undefined
                    ? String(row[tabularMapping.inspector] ?? '').trim()
                    : '';

                const unitPriceVal = tabularMapping.unitPrice !== undefined
                    ? parseNumericCell(row[tabularMapping.unitPrice]) ?? undefined
                    : undefined;

                const itemNameStr = tabularMapping.itemName !== undefined
                    ? String(row[tabularMapping.itemName] ?? '').trim()
                    : undefined;

                const itemUnitStr = tabularMapping.itemUnit !== undefined
                    ? String(row[tabularMapping.itemUnit] ?? '').trim()
                    : undefined;

                if (tabularMapping.projectName !== undefined && !projectName) {
                    projectName = String(row[tabularMapping.projectName] ?? '').trim();
                }
                if (tabularMapping.projectNumber !== undefined && !projectNumber) {
                    projectNumber = String(row[tabularMapping.projectNumber] ?? '').trim();
                }
                if (tabularMapping.contractor !== undefined && !contractor) {
                    contractor = String(row[tabularMapping.contractor] ?? '').trim();
                }

                records.push({
                    itemNumber,
                    itemName: itemNameStr,
                    recordNo: recordNoStr,
                    inspector: inspectorStr,
                    inspectionDate: inspDateStr,
                    quantityApproved: qtyVal,
                    unitPrice: unitPriceVal,
                    workPerformed: workPerfVal || workPerformedPeriod,
                    itemUnit: itemUnitStr,
                    rowIndex: r + 1,
                });
            }
        } else if (isBlockSheet) {
            // ── MODO BLOQUES DAR ("Item Name:", "Spec Code:", "Item Number:") ─
            detectedFormatType = 'dar_blocks';
            let currentItemNumber = '';
            let currentItemName = '';
            let currentSpecCode = '';
            let currentUnitPrice: number | undefined = undefined;
            let currentItemUnit: string | undefined = undefined;
            let blockCols: ColumnMapping | null = null;

            for (let r = 0; r < matrix.length; r++) {
                const row = matrix[r];
                if (!row || row.length === 0) continue;

                // Buscar cabecera de bloque de ítem
                let foundItemNumberInRow = '';
                let foundItemNameInRow = '';
                let foundSpecCodeInRow = '';
                let foundUnitPriceInRow: number | undefined = undefined;
                let foundItemUnitInRow: string | undefined = undefined;

                for (let c = 0; c < row.length; c++) {
                    const cellStr = String(row[c] ?? '').trim();
                    if (!cellStr) continue;
                    const lower = cellStr.toLowerCase();

                    if (lower.includes('item number')) {
                        sawItemNumber = true;
                        detectedColumnsSet.add('Item Number');
                        const inline = cellStr.replace(/item\s*number\s*[:\-]?\s*/i, '').trim();
                        if (inline) {
                            foundItemNumberInRow = inline;
                        } else {
                            for (let nc = c + 1; nc < row.length; nc++) {
                                const nv = String(row[nc] ?? '').trim();
                                if (nv) {
                                    foundItemNumberInRow = nv;
                                    break;
                                }
                            }
                        }
                    } else if (lower.includes('item name')) {
                        const inline = cellStr.replace(/item\s*name\s*[:\-]?\s*/i, '').trim();
                        if (inline) {
                            foundItemNameInRow = inline;
                        } else {
                            for (let nc = c + 1; nc < row.length; nc++) {
                                const nv = String(row[nc] ?? '').trim();
                                if (nv) {
                                    foundItemNameInRow = nv;
                                    break;
                                }
                            }
                        }
                    } else if (lower.includes('spec code')) {
                        const inline = cellStr.replace(/spec\s*code\s*[:\-]?\s*/i, '').trim();
                        if (inline) {
                            foundSpecCodeInRow = inline;
                        } else {
                            for (let nc = c + 1; nc < row.length; nc++) {
                                const nv = String(row[nc] ?? '').trim();
                                if (nv) {
                                    foundSpecCodeInRow = nv;
                                    break;
                                }
                            }
                        }
                    } else if (lower.includes('unit price')) {
                        detectedColumnsSet.add('Unit Price');
                        const inline = cellStr.replace(/unit\s*price\s*[:\-]?\s*/i, '').trim();
                        const parsedInline = parseNumericCell(inline);
                        if (parsedInline !== null) {
                            foundUnitPriceInRow = parsedInline;
                        } else {
                            for (let nc = c + 1; nc < row.length; nc++) {
                                const nv = parseNumericCell(row[nc]);
                                if (nv !== null) {
                                    foundUnitPriceInRow = nv;
                                    break;
                                }
                            }
                        }
                    } else if (lower === 'unit:' || lower === 'item unit:') {
                        for (let nc = c + 1; nc < row.length; nc++) {
                            const nv = String(row[nc] ?? '').trim();
                            if (nv) {
                                foundItemUnitInRow = nv;
                                break;
                            }
                        }
                    }
                }

                if (foundItemNumberInRow) {
                    currentItemNumber = foundItemNumberInRow;
                    currentItemName = foundItemNameInRow || '';
                    currentSpecCode = foundSpecCodeInRow || '';
                    currentUnitPrice = foundUnitPriceInRow;
                    currentItemUnit = foundItemUnitInRow;
                    allItemNumbersSet.add(currentItemNumber);
                    blockCols = null;
                    continue;
                }

                if (!currentItemNumber) continue;

                // Detectar cabecera de tabla del bloque
                const rowCols: ColumnMapping = {};
                let headerMatches = 0;
                row.forEach((cell, idx) => {
                    const cls = classifyHeaderCell(cell);
                    if (cls && rowCols[cls] === undefined) {
                        rowCols[cls] = idx;
                        headerMatches++;
                    }
                });

                if (
                    headerMatches >= 2 &&
                    (rowCols.recordNo !== undefined || rowCols.inspector !== undefined) &&
                    (rowCols.quantityApproved !== undefined || rowCols.inspectionDate !== undefined)
                ) {
                    blockCols = rowCols;
                    if (blockCols.recordNo !== undefined) { sawRecordNo = true; detectedColumnsSet.add('Record No.'); }
                    if (blockCols.inspector !== undefined) { sawInspector = true; detectedColumnsSet.add('Inspector'); }
                    if (blockCols.quantityApproved !== undefined) { sawQuantityApproved = true; detectedColumnsSet.add('Quantity Verified and Approved'); }
                    if (blockCols.inspectionDate !== undefined) { sawInspectionDate = true; detectedColumnsSet.add('Inspection Date'); }
                    if (blockCols.workPerformed !== undefined) { sawWorkPerformed = true; detectedColumnsSet.add('Work Performed'); }
                    if (blockCols.unitPrice !== undefined) { detectedColumnsSet.add('Unit Price'); }
                    continue;
                }

                // Leer fila de registro del bloque
                if (blockCols) {
                    if (isSummaryOrTotalRow(row, blockCols.recordNo)) continue;

                    const recordNoStr = blockCols.recordNo !== undefined
                        ? String(row[blockCols.recordNo] ?? '').trim()
                        : '';
                    if (!recordNoStr) continue;

                    const qtyVal = blockCols.quantityApproved !== undefined
                        ? parseNumericCell(row[blockCols.quantityApproved])
                        : null;
                    if (qtyVal === null) continue;

                    const inspDateStr = blockCols.inspectionDate !== undefined
                        ? (parseExcelDateValue(row[blockCols.inspectionDate]) || String(row[blockCols.inspectionDate] ?? '').trim())
                        : '';

                    const inspectorStr = blockCols.inspector !== undefined
                        ? String(row[blockCols.inspector] ?? '').trim()
                        : '';

                    const rowWorkPerf = blockCols.workPerformed !== undefined
                        ? String(row[blockCols.workPerformed] ?? '').trim()
                        : '';
                    if (rowWorkPerf) {
                        const endD = extractPeriodEndDate(rowWorkPerf);
                        if (endD) certDate = endD;
                    }

                    const rowUnitPrice = blockCols.unitPrice !== undefined
                        ? parseNumericCell(row[blockCols.unitPrice]) ?? currentUnitPrice
                        : currentUnitPrice;

                    records.push({
                        itemNumber: currentItemNumber,
                        itemName: currentItemName || undefined,
                        specCode: currentSpecCode || undefined,
                        recordNo: recordNoStr,
                        inspector: inspectorStr,
                        inspectionDate: inspDateStr,
                        quantityApproved: qtyVal,
                        unitPrice: rowUnitPrice,
                        workPerformed: rowWorkPerf || workPerformedPeriod,
                        itemUnit: currentItemUnit,
                        rowIndex: r + 1,
                    });
                }
            }
        }
    }

    // Verificar columnas/campos indispensables faltantes y reportar exactamente qué falta
    const missingFields: string[] = [];
    if (!sawItemNumber) missingFields.push('Item Number');
    if (!sawRecordNo) missingFields.push('Record No.');
    if (!sawInspector) missingFields.push('Inspector');
    if (!sawInspectionDate) missingFields.push('Inspection Date');
    if (!sawQuantityApproved) missingFields.push('Quantity Verified and Approved');
    if (!sawWorkPerformed || !certDate) missingFields.push('Work Performed (período con fecha final)');

    if (missingFields.length > 0) {
        throw new Error(
            `El archivo Excel no contiene los siguientes campos indispensables: ${missingFields.join(', ')}.`
        );
    }

    if (records.length === 0) {
        throw new Error('No se encontraron registros válidos con cantidades en el archivo Excel.');
    }

    return {
        projectName,
        projectNumber,
        contractor,
        workPerformedPeriod,
        certDate,
        records,
        allItemNumbers: Array.from(allItemNumbersSet),
        detectedColumns: Array.from(detectedColumnsSet),
        formatType: detectedFormatType,
    };
}

// ─── Construcción del Libro Excel (Plantilla Oficial ACT-117A) ───────────────

function formatExcelProjectNumber(raw: string): string {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    if (/^AC-/i.test(trimmed)) return trimmed.toUpperCase();
    if (/^\d+$/.test(trimmed)) return `AC-${trimmed}`;
    return trimmed;
}

function buildSheetName(displayItemNum: string, pageNum: number, totalPages: number): string {
    const clean = String(displayItemNum).replace(/[:\\\/\?\*\[\]]/g, '-').trim();
    if (totalPages <= 1) {
        return `Item ${clean}`.substring(0, 31);
    }
    const suffix = ` (${pageNum} de ${totalPages})`;
    const baseMax = 31 - suffix.length;
    return `Item ${clean}`.substring(0, baseMax) + suffix;
}

async function cloneWorksheetClean(source: ExcelJS.Worksheet, target: ExcelJS.Worksheet) {
    source.columns.forEach((col, i) => {
        if (col && col.width) target.getColumn(i + 1).width = col.width;
    });

    source.eachRow({ includeEmpty: true }, (row, rowNum) => {
        const newRow = target.getRow(rowNum);
        if (row.height) newRow.height = row.height;

        row.eachCell({ includeEmpty: true }, (cell, colNum) => {
            const newCell = newRow.getCell(colNum);
            if (cell.value && typeof cell.value === 'object' && 'formula' in cell.value) {
                newCell.value = { ...(cell.value as ExcelJS.CellFormulaValue) };
            } else {
                newCell.value = cell.value;
            }
            if (cell.style) {
                try {
                    newCell.style = JSON.parse(JSON.stringify(cell.style));
                } catch {}
            }
        });
        newRow.commit();
    });

    // @ts-ignore acceder a merges internos de ExcelJS
    const merges = source._merges || {};
    Object.values(merges).forEach((m: any) => {
        try {
            if (m && m.range) target.mergeCells(m.range);
            else if (m && m.model) target.mergeCells(m.model.top, m.model.left, m.model.bottom, m.model.right);
        } catch {}
    });

    if (source.pageSetup) {
        target.pageSetup = { ...source.pageSetup };
    }
}

function setupInstitutionalHeader(ws: ExcelJS.Worksheet) {
    ['A1:CB1', 'A1:BT1', 'A1:BU1', 'BV1:CB1', 'A2:CB2', 'A2:BT2', 'A2:BU2', 'BV2:CB2'].forEach(r => {
        try { ws.unMergeCells(r); } catch {}
    });
    for (let c = 1; c <= 80; c++) {
        ws.getCell(1, c).value = '';
        ws.getCell(2, c).value = '';
    }
    try { ws.mergeCells('A1:BU1'); ws.mergeCells('BV1:CB1'); } catch {}
    ws.getCell('A1').value = 'Government of Puerto Rico';
    ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getCell('A1').font = { name: 'Arial', size: 9, bold: false, color: { argb: 'FF000000' } };
    ws.getCell('BV1').value = 'ACT-117A';
    ws.getCell('BV1').alignment = { horizontal: 'right', vertical: 'middle' };
    ws.getCell('BV1').font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF000000' } };

    try { ws.mergeCells('A2:BU2'); ws.mergeCells('BV2:CB2'); } catch {}
    ws.getCell('A2').value = 'Department of Transportation and Public Works';
    ws.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getCell('A2').font = { name: 'Arial', size: 9, bold: false, color: { argb: 'FF000000' } };
    ws.getCell('BV2').value = '(6/09)';
    ws.getCell('BV2').alignment = { horizontal: 'right', vertical: 'middle' };
    ws.getCell('BV2').font = { name: 'Arial', size: 9, bold: false, color: { argb: 'FF000000' } };

    try { ws.mergeCells('A3:CB3'); } catch {}
    ws.getCell('A3').value = 'HIGHWAY AND TRANSPORTATION AUTHORITY';
    ws.getCell('A3').alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getCell('A3').font = { name: 'Arial', size: 9, bold: false, color: { argb: 'FF000000' } };

    for (let c = 1; c <= 80; c++) ws.getCell(4, c).value = '';

    try { ws.mergeCells('A5:CB5'); } catch {}
    ws.getCell('A5').value = 'ITEM CERTIFICATION WORKSHEET';
    ws.getCell('A5').alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getCell('A5').font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF000000' } };

    ws.getRow(1).height = 15;
    ws.getRow(2).height = 15;
    ws.getRow(3).height = 16;
    ws.getRow(4).height = 8;
    ws.getRow(5).height = 18;
}

function fillWorksheetHeader(
    ws: ExcelJS.Worksheet,
    headerData: {
        projectName: string;
        projectNumber: string;
        contractor: string;
        itemNo: string;
        unitPrice: number;
        itemDescription: string;
        itemUnit: string;
        certNumber: string;
        certDate: string;
        pageNum: number;
        totalPages: number;
    }
) {
    setupInstitutionalHeader(ws);

    const setCell = (
        coord: string,
        val: ExcelJS.CellValue,
        opts: { bold?: boolean; align?: 'left' | 'center' | 'right'; numFmt?: string; wrapText?: boolean } = {}
    ) => {
        const cell = ws.getCell(coord);
        cell.value = val;
        cell.font = { name: 'Arial', size: 9, bold: !!opts.bold, color: { argb: 'FF000000' } };
        if (opts.numFmt) cell.numFmt = opts.numFmt;
        cell.alignment = {
            vertical: 'middle',
            horizontal: opts.align || 'left',
            wrapText: opts.wrapText !== false,
        };
    };

    setCell(TEMPLATE_CELLS.PROJECT_NAME, headerData.projectName, { align: 'left', wrapText: true });
    setCell(TEMPLATE_CELLS.PROJECT_NUM, headerData.projectNumber, { align: 'left', wrapText: true });
    setCell(TEMPLATE_CELLS.CONTRACTOR, headerData.contractor, { align: 'left', wrapText: true });
    setCell(TEMPLATE_CELLS.ITEM_NO, headerData.itemNo, { bold: true, align: 'center', numFmt: '@', wrapText: true });
    setCell(TEMPLATE_CELLS.UNIT_PRICE, headerData.unitPrice, { align: 'right', numFmt: '"$"#,##0.00', wrapText: false });
    setCell(TEMPLATE_CELLS.ITEM_DESC, headerData.itemDescription, { align: 'left', wrapText: true });
    setCell(TEMPLATE_CELLS.ITEM_UNIT, headerData.itemUnit, { align: 'center', numFmt: '@', wrapText: true });
    setCell(TEMPLATE_CELLS.CERT_NUM, headerData.certNumber, { bold: true, align: 'center', numFmt: '@', wrapText: false });
    setCell(TEMPLATE_CELLS.CERT_DATE, headerData.certDate, { align: 'center', numFmt: '@', wrapText: false });
    setCell(TEMPLATE_CELLS.PAGE_NUM, headerData.pageNum, { bold: true, align: 'center', numFmt: '0', wrapText: false });
    setCell(TEMPLATE_CELLS.TOTAL_PAGES, headerData.totalPages, { bold: true, align: 'center', numFmt: '0', wrapText: false });

    // Ajuste dinámico de altura de filas de cabecera para prevenir cualquier corte de texto
    ws.getRow(6).height = calculateRowHeightForTexts(
        [{ text: headerData.projectName, maxChars: CHAR_WIDTH_LIMITS.PROJECT_NAME }],
        24,
        14.5,
        8
    );
    ws.getRow(7).height = calculateRowHeightForTexts(
        [{ text: headerData.projectNumber, maxChars: CHAR_WIDTH_LIMITS.PROJECT_NUM }],
        20,
        14.5,
        6
    );
    ws.getRow(8).height = calculateRowHeightForTexts(
        [
            { text: headerData.contractor, maxChars: CHAR_WIDTH_LIMITS.CONTRACTOR },
            { text: headerData.itemDescription, maxChars: CHAR_WIDTH_LIMITS.ITEM_DESC },
        ],
        22,
        14.5,
        8
    );
}

function clearDetailRow(ws: ExcelJS.Worksheet, rowNum: number) {
    ws.getCell(rowNum, 3).value = '';   // C: Location
    ws.getCell(rowNum, 28).value = '';  // AB: Calculations
    ws.getCell(rowNum, 56).value = '';  // BD: Quantity
    ws.getCell(rowNum, 62).value = '';  // BJ: Amount
    ws.getCell(rowNum, 69).value = '';  // BQ: Insp.
    ws.getCell(rowNum, 72).value = '';  // BT: Date
    ws.getCell(rowNum, 76).value = '';  // BX: Page
    ws.getRow(rowNum).height = 20;
}

function fillWorksheetRows(
    ws: ExcelJS.Worksheet,
    pageRecords: Act117ARecord[],
    unitPrice: number
) {
    for (let i = 0; i < MAX_ROWS_PER_SHEET; i++) {
        const excelRow = DATA_ROW_START + i;
        const rec = pageRecords[i];

        if (!rec) {
            clearDetailRow(ws, excelRow);
            continue;
        }

        const locationText = `Record No.: ${rec.recordNo} | Inspection Date: ${rec.inspectionDate}`;
        const calculationsText = rec.inspector || '';
        const qty = rec.quantityApproved;
        const amount = roundConventional(qty * unitPrice, 2);

        const locCell = ws.getCell(excelRow, 3);
        locCell.value = locationText;
        locCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
        locCell.font = { name: 'Arial', size: 9, bold: false, color: { argb: 'FF000000' } };

        const calcCell = ws.getCell(excelRow, 28);
        calcCell.value = calculationsText;
        calcCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
        calcCell.font = { name: 'Arial', size: 9, bold: false, color: { argb: 'FF000000' } };

        const qtyCell = ws.getCell(excelRow, 56);
        qtyCell.value = qty;
        qtyCell.alignment = { vertical: 'middle', horizontal: 'right', wrapText: false };
        qtyCell.numFmt = buildQtyNumFmt(qty);
        qtyCell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF000000' } };

        const amtCell = ws.getCell(excelRow, 62);
        amtCell.value = { formula: `ROUND(AO7*BD${excelRow},2)`, result: amount };
        amtCell.alignment = { vertical: 'middle', horizontal: 'right', wrapText: false };
        amtCell.numFmt = '"$"#,##0.00';
        amtCell.font = { name: 'Arial', size: 9, bold: false, color: { argb: 'FF000000' } };

        ws.getCell(excelRow, 69).value = '';
        ws.getCell(excelRow, 72).value = '';
        ws.getCell(excelRow, 76).value = '';

        ws.getRow(excelRow).height = calculateRowHeightForTexts(
            [
                { text: locationText, maxChars: CHAR_WIDTH_LIMITS.LOCATION },
                { text: calculationsText, maxChars: CHAR_WIDTH_LIMITS.CALCULATIONS },
            ],
            22,
            14.5,
            8
        );
    }
}

function applyWorksheetTotals(
    ws: ExcelJS.Worksheet,
    ctx: {
        pageIdx: number;
        totalPages: number;
        pageRecords: Act117ARecord[];
        unitPrice: number;
        totalItemQty: number;
        totalItemAmount: number;
        sheetNames: string[];
    }
) {
    const { pageIdx, totalPages, pageRecords, unitPrice, totalItemQty, totalItemAmount, sheetNames } = ctx;
    const pageQty = pageRecords.reduce((s, r) => s + r.quantityApproved, 0);
    const pageAmount = pageRecords.reduce((s, r) => s + roundConventional(r.quantityApproved * unitPrice, 2), 0);

    try { if ((ws as any)._merges?.['BE30']) ws.unMergeCells('BE30:BI30'); } catch {}
    try { ws.mergeCells('BD30:BI30'); } catch {}
    try { if ((ws as any)._merges?.['BK30']) ws.unMergeCells('BK30:BP30'); } catch {}
    try { ws.mergeCells('BJ30:BP30'); } catch {}

    const valFont = { bold: true, size: 9, name: 'Arial', color: { argb: 'FF000000' } };
    const lblFont = { bold: true, size: 9, name: 'Arial', color: { argb: 'FF000000' } };
    const lblAlign = { horizontal: 'center' as const, vertical: 'middle' as const, shrinkToFit: true };

    // Determinar formato numérico del total de cantidad para preservar precisión decimal
    const maxDecInItem = pageRecords.reduce((m, r) => Math.max(m, countSignificantDecimals(r.quantityApproved)), 0);
    const totalDec = Math.max(maxDecInItem, countSignificantDecimals(totalItemQty));
    const totalQtyNumFmt = totalDec <= 0 ? '#,##0' : `#,##0.${'0'.repeat(Math.min(8, totalDec))}`;

    if (totalPages <= 1) {
        ws.getCell('BD28').value = { formula: 'SUM(BD13:BD27)', result: totalItemQty };
        ws.getCell('BD28').font = valFont;
        ws.getCell('BD28').numFmt = totalQtyNumFmt;
        ws.getCell('BJ28').value = { formula: 'SUM(BJ13:BJ27)', result: totalItemAmount };
        ws.getCell('BJ28').font = valFont;
        ws.getCell('BJ28').numFmt = '"$"#,##0.00';

        ws.getCell('BD30').value = 'Total';
        ws.getCell('BD30').font = lblFont;
        ws.getCell('BD30').alignment = lblAlign;
        ws.getCell('BJ30').value = 'Total';
        ws.getCell('BJ30').font = lblFont;
        ws.getCell('BJ30').alignment = lblAlign;
    } else if (pageIdx < totalPages - 1) {
        ws.getCell('BD28').value = { formula: 'SUM(BD13:BD27)', result: pageQty };
        ws.getCell('BD28').font = valFont;
        ws.getCell('BD28').numFmt = totalQtyNumFmt;
        ws.getCell('BJ28').value = { formula: 'SUM(BJ13:BJ27)', result: pageAmount };
        ws.getCell('BJ28').font = valFont;
        ws.getCell('BJ28').numFmt = '"$"#,##0.00';

        ws.getCell('BD30').value = 'Sub-Total';
        ws.getCell('BD30').font = lblFont;
        ws.getCell('BD30').alignment = lblAlign;
        ws.getCell('BJ30').value = 'Sub-Total';
        ws.getCell('BJ30').font = lblFont;
        ws.getCell('BJ30').alignment = lblAlign;
    } else {
        // Última hoja de múltiples páginas: sumar páginas anteriores + filas de esta última página (sin referencia circular)
        const prevSheets = sheetNames.slice(0, -1);
        const qtyTerms = [...prevSheets.map(s => `'${s}'!BD28`), 'SUM(BD13:BD27)'];
        const amtTerms = [...prevSheets.map(s => `'${s}'!BJ28`), 'SUM(BJ13:BJ27)'];

        ws.getCell('BD28').value = { formula: qtyTerms.join('+'), result: totalItemQty };
        ws.getCell('BD28').font = valFont;
        ws.getCell('BD28').numFmt = totalQtyNumFmt;
        ws.getCell('BJ28').value = { formula: amtTerms.join('+'), result: totalItemAmount };
        ws.getCell('BJ28').font = valFont;
        ws.getCell('BJ28').numFmt = '"$"#,##0.00';

        ws.getCell('BD30').value = 'Gran Total';
        ws.getCell('BD30').font = lblFont;
        ws.getCell('BD30').alignment = lblAlign;
        ws.getCell('BJ30').value = 'Gran Total';
        ws.getCell('BJ30').font = lblFont;
        ws.getCell('BJ30').alignment = lblAlign;
    }

    ws.getRow(28).height = 18;
    ws.getRow(30).height = 16;
}

function fillInspectorLegend(ws: ExcelJS.Worksheet, records: Act117ARecord[]) {
    const uniqueInspectors: string[] = [];
    for (const r of records) {
        const name = (r.inspector || '').trim();
        if (name && !uniqueInspectors.some(u => u.toLowerCase() === name.toLowerCase())) {
            uniqueInspectors.push(name);
        }
    }

    for (let row = 29; row <= 38; row++) {
        const idx = row - 29;
        const cell = ws.getCell(`N${row}`);
        cell.value = idx < uniqueInspectors.length ? uniqueInspectors[idx] : '';
        cell.alignment = { vertical: 'bottom', horizontal: 'left', wrapText: true };
        cell.font = { name: 'Arial', size: 9, bold: false, color: { argb: 'FF000000' } };
    }
}

function ensureBordersAndPrintSetup(ws: ExcelJS.Worksheet) {
    const borderMedium = { style: 'medium' as const, color: { argb: 'FF000000' } };
    const borderThin = { style: 'thin' as const, color: { argb: 'FF000000' } };

    for (let c = 3; c <= 78; c++) {
        ws.getCell(11, c).border = { ...(ws.getCell(11, c).border || {}), top: borderMedium };
        ws.getCell(12, c).border = { ...(ws.getCell(12, c).border || {}), bottom: borderMedium };
    }

    const headerLeft = [3, 28, 56, 62, 69];
    const headerRight = [27, 55, 61, 68, 78];
    for (let r = 11; r <= 12; r++) {
        headerLeft.forEach(c => {
            ws.getCell(r, c).border = { ...(ws.getCell(r, c).border || {}), left: borderMedium };
        });
        headerRight.forEach(c => {
            ws.getCell(r, c).border = { ...(ws.getCell(r, c).border || {}), right: borderMedium };
        });
    }

    const detailLeft = [3, 28, 56, 62, 69, 72, 76];
    const detailRight = [27, 55, 61, 68, 71, 75, 78];
    for (let r = DATA_ROW_START; r <= DATA_ROW_END; r++) {
        for (let c = 3; c <= 78; c++) {
            ws.getCell(r, c).border = { ...(ws.getCell(r, c).border || {}), bottom: borderThin };
        }
        detailLeft.forEach(c => {
            ws.getCell(r, c).border = { ...(ws.getCell(r, c).border || {}), left: borderMedium };
        });
        detailRight.forEach(c => {
            ws.getCell(r, c).border = { ...(ws.getCell(r, c).border || {}), right: borderMedium };
        });
    }

    for (let c = 56; c <= 78; c++) {
        ws.getCell(29, c).border = { ...(ws.getCell(29, c).border || {}), bottom: borderMedium };
    }

    ws.pageSetup = {
        ...(ws.pageSetup || {}),
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 1,
        horizontalCentered: true,
        verticalCentered: true,
        printArea: PRINT_AREA_RANGE,
        margins: { left: 0.25, right: 0.25, top: 0.25, bottom: 0.25, header: 0.1, footer: 0.1 },
    };
}

function quoteSheetNameForFormula(name: string): string {
    return `'${String(name).replace(/'/g, "''")}'`;
}

interface SummarySheetRowRef {
    item: Act117AItemGroup;
    firstSheetName: string;
    lastSheetName: string;
}

function buildAct117ASummaryWorksheet(
    workbook: ExcelJS.Workbook,
    params: {
        projectName: string;
        projectNumber: string;
        contractor: string;
        certNumber: string;
        certDate: string;
        workPerformedPeriod: string;
        totalSheets: number;
        sumTotalAmount: number;
        itemRefs: SummarySheetRowRef[];
    }
): ExcelJS.Worksheet {
    const ws = workbook.addWorksheet('Resumen ACT-117A');

    // Configurar anchos de columnas (8 columnas: A..H)
    ws.columns = [
        { width: 12 }, // A: Item No.
        { width: 44 }, // B: Item Description
        { width: 10 }, // C: Unit
        { width: 15 }, // D: Unit Price
        { width: 16 }, // E: Total Quantity
        { width: 18 }, // F: Total Amount
        { width: 13 }, // G: Hojas ACT-117A
        { width: 26 }, // H: Hoja de Referencia
    ];

    const black = { argb: 'FF000000' };
    const white = { argb: 'FFFFFFFF' };
    const borderThin = { style: 'thin' as const, color: black };
    const borderMedium = { style: 'medium' as const, color: black };
    const fullThinBorder = { top: borderThin, bottom: borderThin, left: borderThin, right: borderThin };

    // Encabezado institucional
    ws.mergeCells('A1:H1');
    ws.getCell('A1').value = 'Government of Puerto Rico — Department of Transportation and Public Works';
    ws.getCell('A1').font = { name: 'Arial', size: 9, bold: false, color: black };
    ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(1).height = 16;

    ws.mergeCells('A2:H2');
    ws.getCell('A2').value = 'HIGHWAY AND TRANSPORTATION AUTHORITY';
    ws.getCell('A2').font = { name: 'Arial', size: 9, bold: false, color: black };
    ws.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(2).height = 16;

    ws.mergeCells('A3:H3');
    ws.getCell('A3').value = 'RESUMEN DE TOTALES — ACT-117A (ITEM CERTIFICATION WORKSHEET)';
    ws.getCell('A3').font = { name: 'Arial', size: 11, bold: true, color: black };
    ws.getCell('A3').alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(3).height = 22;

    ws.getRow(4).height = 8;

    // Bloque de información del proyecto y certificación (filas 5 a 7)
    const setMetaRow = (
        rowNum: number,
        leftLabel: string,
        leftVal: string,
        rightLabel: string,
        rightVal: string | number,
        minHeight = 20
    ) => {
        ws.mergeCells(`B${rowNum}:E${rowNum}`);
        ws.mergeCells(`G${rowNum}:H${rowNum}`);

        const lblLeft = ws.getCell(`A${rowNum}`);
        lblLeft.value = leftLabel;
        lblLeft.font = { name: 'Arial', size: 9, bold: true, color: black };
        lblLeft.alignment = { horizontal: 'left', vertical: 'middle' };

        const valLeft = ws.getCell(`B${rowNum}`);
        valLeft.value = leftVal;
        valLeft.font = { name: 'Arial', size: 9, bold: false, color: black };
        valLeft.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

        const lblRight = ws.getCell(`F${rowNum}`);
        lblRight.value = rightLabel;
        lblRight.font = { name: 'Arial', size: 9, bold: true, color: black };
        lblRight.alignment = { horizontal: 'right', vertical: 'middle' };

        const valRight = ws.getCell(`G${rowNum}`);
        valRight.value = rightVal;
        valRight.font = { name: 'Arial', size: 9, bold: true, color: black };
        valRight.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

        for (let c = 1; c <= 8; c++) {
            ws.getCell(rowNum, c).border = fullThinBorder;
            if (c === 1 || c === 6) {
                ws.getCell(rowNum, c).fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: 'FFF1F5F9' },
                };
            }
        }

        ws.getRow(rowNum).height = calculateRowHeightForTexts(
            [{ text: leftVal, maxChars: 65 }],
            minHeight,
            14,
            6
        );
    };

    setMetaRow(5, 'Project Name:', params.projectName, 'Cert. Num.:', params.certNumber, 22);
    setMetaRow(6, 'Project No.:', params.projectNumber, 'Cert. Date:', params.certDate, 20);
    setMetaRow(7, 'Contractor:', params.contractor, 'Hojas ACT-117A:', params.totalSheets, 20);

    ws.getRow(8).height = 10;

    // Encabezados de la tabla (fila 9)
    const headerRowNum = 9;
    const headers = [
        'Item No.',
        'Item Description',
        'Unit',
        'Unit Price',
        'Total Quantity',
        'Total Amount',
        'Hojas',
        'Hoja ACT-117A (Total)',
    ];
    headers.forEach((title, idx) => {
        const cell = ws.getCell(headerRowNum, idx + 1);
        cell.value = title;
        cell.font = { name: 'Arial', size: 9, bold: true, color: white };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF1E293B' },
        };
        cell.border = {
            top: borderMedium,
            bottom: borderMedium,
            left: borderThin,
            right: borderThin,
        };
    });
    ws.getRow(headerRowNum).height = 24;

    // Filas por cada Item / grupo de hojas ACT-117A
    const dataStartRow = headerRowNum + 1; // 10
    params.itemRefs.forEach((ref, idx) => {
        const rowNum = dataStartRow + idx;
        const { item, lastSheetName } = ref;
        const quotedSheet = quoteSheetNameForFormula(lastSheetName);

        const maxDecInItem = item.records.reduce(
            (m, r) => Math.max(m, countSignificantDecimals(r.quantityApproved)),
            0
        );
        const totalDec = Math.max(maxDecInItem, countSignificantDecimals(item.totalQuantity));
        const totalQtyNumFmt = totalDec <= 0 ? '#,##0' : `#,##0.${'0'.repeat(Math.min(8, totalDec))}`;

        const cItem = ws.getCell(rowNum, 1);
        cItem.value = item.displayItemNumber;
        cItem.numFmt = '@';
        cItem.alignment = { horizontal: 'center', vertical: 'middle' };
        cItem.font = { name: 'Arial', size: 9, bold: true, color: black };

        const cDesc = ws.getCell(rowNum, 2);
        cDesc.value = item.itemName;
        cDesc.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
        cDesc.font = { name: 'Arial', size: 9, bold: false, color: black };

        const cUnit = ws.getCell(rowNum, 3);
        cUnit.value = item.itemUnit;
        cUnit.numFmt = '@';
        cUnit.alignment = { horizontal: 'center', vertical: 'middle' };
        cUnit.font = { name: 'Arial', size: 9, bold: false, color: black };

        const cPrice = ws.getCell(rowNum, 4);
        cPrice.value = { formula: `${quotedSheet}!AO7`, result: item.unitPrice };
        cPrice.numFmt = '"$"#,##0.00';
        cPrice.alignment = { horizontal: 'right', vertical: 'middle' };
        cPrice.font = { name: 'Arial', size: 9, bold: false, color: black };

        const cQty = ws.getCell(rowNum, 5);
        cQty.value = { formula: `${quotedSheet}!BD28`, result: item.totalQuantity };
        cQty.numFmt = totalQtyNumFmt;
        cQty.alignment = { horizontal: 'right', vertical: 'middle' };
        cQty.font = { name: 'Arial', size: 9, bold: false, color: black };

        const cAmt = ws.getCell(rowNum, 6);
        cAmt.value = { formula: `${quotedSheet}!BJ28`, result: item.totalAmount };
        cAmt.numFmt = '"$"#,##0.00';
        cAmt.alignment = { horizontal: 'right', vertical: 'middle' };
        cAmt.font = { name: 'Arial', size: 9, bold: true, color: black };

        const cSheets = ws.getCell(rowNum, 7);
        cSheets.value = item.sheetsCount;
        cSheets.numFmt = '0';
        cSheets.alignment = { horizontal: 'center', vertical: 'middle' };
        cSheets.font = { name: 'Arial', size: 9, bold: false, color: black };

        const cRef = ws.getCell(rowNum, 8);
        cRef.value = item.sheetsCount > 1
            ? `${ref.firstSheetName} .. ${lastSheetName}`
            : lastSheetName;
        cRef.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
        cRef.font = { name: 'Arial', size: 8.5, bold: false, color: { argb: 'FF334155' } };

        const isStriped = idx % 2 === 1;
        for (let c = 1; c <= 8; c++) {
            ws.getCell(rowNum, c).border = fullThinBorder;
            if (isStriped) {
                ws.getCell(rowNum, c).fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: 'FFF8FAFC' },
                };
            }
        }

        ws.getRow(rowNum).height = calculateRowHeightForTexts(
            [
                { text: item.itemName, maxChars: 42 },
                { text: String(cRef.value || ''), maxChars: 24 },
            ],
            20,
            14,
            6
        );
    });

    const dataEndRow = dataStartRow + params.itemRefs.length - 1;
    const totalRowNum = dataEndRow + 1;

    // Fila de Gran Total
    ws.mergeCells(`A${totalRowNum}:E${totalRowNum}`);
    const totalLabelCell = ws.getCell(`A${totalRowNum}`);
    totalLabelCell.value = 'GRAN TOTAL (SUMA DE TOTALES DE TODAS LAS HOJAS ACT-117A)';
    totalLabelCell.font = { name: 'Arial', size: 10, bold: true, color: black };
    totalLabelCell.alignment = { horizontal: 'right', vertical: 'middle' };

    const totalAmtCell = ws.getCell(totalRowNum, 6);
    totalAmtCell.value = {
        formula: `SUM(F${dataStartRow}:F${dataEndRow})`,
        result: params.sumTotalAmount,
    };
    totalAmtCell.numFmt = '"$"#,##0.00';
    totalAmtCell.font = { name: 'Arial', size: 10, bold: true, color: black };
    totalAmtCell.alignment = { horizontal: 'right', vertical: 'middle' };

    const totalSheetsCell = ws.getCell(totalRowNum, 7);
    totalSheetsCell.value = {
        formula: `SUM(G${dataStartRow}:G${dataEndRow})`,
        result: params.totalSheets,
    };
    totalSheetsCell.numFmt = '0';
    totalSheetsCell.font = { name: 'Arial', size: 10, bold: true, color: black };
    totalSheetsCell.alignment = { horizontal: 'center', vertical: 'middle' };

    const totalItemsNoteCell = ws.getCell(totalRowNum, 8);
    totalItemsNoteCell.value = `${params.itemRefs.length} partida(s)`;
    totalItemsNoteCell.font = { name: 'Arial', size: 9, bold: true, color: black };
    totalItemsNoteCell.alignment = { horizontal: 'center', vertical: 'middle' };

    for (let c = 1; c <= 8; c++) {
        const cell = ws.getCell(totalRowNum, c);
        cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFD1FAE5' },
        };
        cell.border = {
            top: borderMedium,
            bottom: borderMedium,
            left: c === 1 ? borderMedium : borderThin,
            right: c === 8 ? borderMedium : borderThin,
        };
    }
    ws.getRow(totalRowNum).height = 24;

    ws.pageSetup = {
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        horizontalCentered: true,
        margins: { left: 0.35, right: 0.35, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    };

    return ws;
}

// ─── Paginación por Item Number ──────────────────────────────────────────────

export function paginateRecordsForItem(records: Act117ARecord[]): Act117ARecord[][] {
    if (records.length === 0) return [];
    const pages: Act117ARecord[][] = [];
    for (let i = 0; i < records.length; i += MAX_ROWS_PER_SHEET) {
        pages.push(records.slice(i, i + MAX_ROWS_PER_SHEET));
    }
    return pages;
}

// ─── Validaciones Automáticas Obligatorias (Punto 10) ────────────────────────

export function validateGeneratedWorkbookAndData(
    workbook: ExcelJS.Workbook,
    parsed: ParsedAct117AExcel,
    processedItems: Act117AItemGroup[],
    omittedItemNumbers: string[],
    certNumber: string,
    certDate: string
): Act117AValidationCheck[] {
    const checks: Act117AValidationCheck[] = [];

    // 1. No existen formularios para Item Number con total aprobado cero
    const zeroItemsInOutput = processedItems.filter(it => it.totalQuantity <= 0);
    checks.push({
        id: 'no-zero-items',
        label: 'Sin formularios para ítems con cantidad total cero',
        passed: zeroItemsInOutput.length === 0,
        detail: zeroItemsInOutput.length === 0
            ? `${omittedItemNumbers.length} ítem(s) con total cero omitidos correctamente.`
            : `Ítems con total cero incluidos indebidamente: ${zeroItemsInOutput.map(i => i.displayItemNumber).join(', ')}`,
    });

    // 2. Todos los Item Number con cantidades aprobadas > 0 están incluidos
    const groupedTotals = new Map<string, number>();
    for (const r of parsed.records) {
        const key = normalizeItemKey(r.itemNumber);
        groupedTotals.set(key, (groupedTotals.get(key) || 0) + r.quantityApproved);
    }
    const expectedNonZeroKeys = Array.from(groupedTotals.entries())
        .filter(([, total]) => total > 0)
        .map(([k]) => k);
    const actualKeys = new Set(processedItems.map(i => normalizeItemKey(i.itemNumber)));
    const missingNonZero = expectedNonZeroKeys.filter(k => !actualKeys.has(k));
    checks.push({
        id: 'all-nonzero-included',
        label: 'Todos los ítems con cantidades aprobadas incluidos',
        passed: missingNonZero.length === 0 && processedItems.length > 0,
        detail: missingNonZero.length === 0
            ? `${processedItems.length} ítem(s) procesados.`
            : `Faltan ítems por incluir: ${missingNonZero.join(', ')}`,
    });

    // 3, 4, 5, 6, 7, 8, 9, 10, 11 sobre las hojas reales del workbook
    let qtyMismatch = false;
    let priceMismatch = false;
    let amountMismatch = false;
    let inspectorMismatch = false;
    let locationMismatch = false;
    let certDateMismatch = false;
    let duplicateDetected = false;
    let textCutRisk = false;
    let printAreaExceeded = false;

    const seenRowSignatures = new Set<string>();
    let wsIdx = 0;

    for (const item of processedItems) {
        const pages = paginateRecordsForItem(item.records);
        for (let p = 0; p < pages.length; p++) {
            const ws = workbook.worksheets[wsIdx++];
            if (!ws) {
                printAreaExceeded = true;
                continue;
            }

            // Cert. Num & Cert. Date
            const wsCertNum = String(ws.getCell(TEMPLATE_CELLS.CERT_NUM).value ?? '').trim();
            const wsCertDate = String(ws.getCell(TEMPLATE_CELLS.CERT_DATE).value ?? '').trim();
            if (wsCertNum !== certNumber || wsCertDate !== certDate) {
                certDateMismatch = true;
            }

            // Unit Price
            const wsUnitPrice = Number(ws.getCell(TEMPLATE_CELLS.UNIT_PRICE).value);
            if (Math.abs(wsUnitPrice - item.unitPrice) > 1e-6) {
                priceMismatch = true;
            }

            // WrapText y altura suficiente en Project Name y Description
            const pNameCell = ws.getCell(TEMPLATE_CELLS.PROJECT_NAME);
            const pNameText = String(pNameCell.value ?? '');
            const neededR6 = calculateRowHeightForTexts([{ text: pNameText, maxChars: CHAR_WIDTH_LIMITS.PROJECT_NAME }], 24);
            if (!pNameCell.alignment?.wrapText || (ws.getRow(6).height || 0) < neededR6) {
                textCutRisk = true;
            }

            const pageRows = pages[p];
            if (pageRows.length > MAX_ROWS_PER_SHEET) {
                printAreaExceeded = true;
            }

            for (let i = 0; i < pageRows.length; i++) {
                const excelRow = DATA_ROW_START + i;
                const rec = pageRows[i];

                // Duplicado exacto dentro de la salida (mismo ítem + rowIndex)
                const sig = `${item.itemNumber}::${rec.rowIndex ?? `${p}-${i}`}`;
                if (seenRowSignatures.has(sig)) duplicateDetected = true;
                seenRowSignatures.add(sig);

                const cellLoc = String(ws.getCell(excelRow, 3).value ?? '');
                const cellCalc = String(ws.getCell(excelRow, 28).value ?? '');
                const cellQty = Number(ws.getCell(excelRow, 56).value);
                const cellAmtObj = ws.getCell(excelRow, 62).value as any;
                const cellAmt = typeof cellAmtObj === 'object' && cellAmtObj !== null ? Number(cellAmtObj.result) : Number(cellAmtObj);

                if (Math.abs(cellQty - rec.quantityApproved) > 1e-8) qtyMismatch = true;
                const expectedAmt = roundConventional(rec.quantityApproved * item.unitPrice, 2);
                if (Math.abs(cellAmt - expectedAmt) > 0.005) amountMismatch = true;
                if (cellCalc !== (rec.inspector || '')) inspectorMismatch = true;
                if (!cellLoc.includes(rec.recordNo) || !cellLoc.includes(rec.inspectionDate)) locationMismatch = true;

                const neededH = calculateRowHeightForTexts(
                    [
                        { text: cellLoc, maxChars: CHAR_WIDTH_LIMITS.LOCATION },
                        { text: cellCalc, maxChars: CHAR_WIDTH_LIMITS.CALCULATIONS },
                    ],
                    22
                );
                if (!ws.getCell(excelRow, 3).alignment?.wrapText || !ws.getCell(excelRow, 28).alignment?.wrapText || (ws.getRow(excelRow).height || 0) < neededH) {
                    textCutRisk = true;
                }
            }

            // Print area & fitToPage
            if (ws.pageSetup?.printArea !== PRINT_AREA_RANGE || ws.pageSetup?.fitToWidth !== 1 || ws.pageSetup?.fitToHeight !== 1) {
                printAreaExceeded = true;
            }
        }
    }

    checks.push({ id: 'qty-exact', label: 'Cantidades coinciden exactamente con el Excel original', passed: !qtyMismatch });
    checks.push({ id: 'unit-price-intact', label: 'Unit Price sin modificaciones', passed: !priceMismatch });
    checks.push({ id: 'amount-calc', label: 'Amount calculados con redondeo decimal convencional', passed: !amountMismatch });
    checks.push({ id: 'inspector-match', label: 'Inspector asociado correctamente en Calculations', passed: !inspectorMismatch });
    checks.push({ id: 'record-date-match', label: 'Record No. y Inspection Date emparejados en Location', passed: !locationMismatch });
    checks.push({ id: 'cert-date-period', label: `Cert Date corresponde al fin de Work Performed (${certDate})`, passed: !certDateMismatch });
    checks.push({ id: 'no-duplicates', label: 'Sin registros duplicados por errores de procesamiento', passed: !duplicateDetected });
    checks.push({ id: 'no-clipped-text', label: 'Wrap Text y alturas de fila ajustadas (sin texto cortado)', passed: !textCutRisk });
    checks.push({ id: 'print-area-ok', label: 'Todas las hojas dentro del área de impresión', passed: !printAreaExceeded });

    // 12. Verificar hoja final 'Resumen ACT-117A' y suma exacta de totales
    const lastWs = workbook.worksheets[workbook.worksheets.length - 1];
    const expectedGrandTotal = roundConventional(
        processedItems.reduce((s, it) => s + it.totalAmount, 0),
        2
    );
    const totalRowIndex = 10 + processedItems.length;
    const summaryValObj = lastWs?.getCell(totalRowIndex, 6).value as any;
    const summaryGrandTotal =
        summaryValObj && typeof summaryValObj === 'object'
            ? Number(summaryValObj.result)
            : Number(summaryValObj);
    const summaryOk =
        !!lastWs &&
        lastWs.name === 'Resumen ACT-117A' &&
        Math.abs(summaryGrandTotal - expectedGrandTotal) <= 0.005;

    checks.push({
        id: 'summary-sheet-ok',
        label: 'Hoja final Resumen ACT-117A con suma exacta de todos los totales',
        passed: summaryOk,
    });

    return checks;
}

// ─── Función Principal ───────────────────────────────────────────────────────

export async function generateAct117AAuto(options: {
    file: File | ArrayBuffer;
    certNumber: string;
    projectId?: string;
    projectCatalog?: ProjectCatalogContext;
    generatePdf?: boolean;
}): Promise<GenerateAct117AAutoResult> {
    const cleanCertNum = String(options.certNumber ?? '').trim();
    if (!cleanCertNum) {
        throw new Error('Falta introducir el número de certificación.');
    }

    // 1. Parsear y validar el Excel cargado
    const parsed = await parseAct117ASourceExcel(options.file);

    // 2. Obtener contexto de PACT si no se inyectó (para Unit Price, Contractor, Item Unit)
    let catalog: ProjectCatalogContext = options.projectCatalog || {};
    if (!options.projectCatalog && options.projectId) {
        const [{ data: projData }, { data: contrData }, { data: contractItems }] = await Promise.all([
            supabase.from('projects').select('*').eq('id', options.projectId).single(),
            supabase.from('contractors').select('*').eq('project_id', options.projectId).maybeSingle(),
            supabase.from('contract_items').select('*').eq('project_id', options.projectId),
        ]);

        catalog = {
            projectName: projData?.name || '',
            projectNumber: projData?.num_act || '',
            contractor: contrData?.name || projData?.contractor_name || projData?.contractor || '',
            contractItems: contractItems || [],
        };
    }

    // A2: Usar exactamente el Project Name y AC Number escritos dentro del archivo Excel cargado (fallback a PACT solo si falta en Excel)
    const finalProjectName = parsed.projectName || catalog.projectName || '';
    const finalProjectNumber = parsed.projectNumber
        ? formatExcelProjectNumber(parsed.projectNumber)
        : formatExcelProjectNumber(catalog.projectNumber || '');
    const finalContractor = parsed.contractor || catalog.contractor || '';

    // 3. Agrupar registros por Item Number preservando el orden natural
    const groupsMap = new Map<string, Act117ARecord[]>();
    for (const rec of parsed.records) {
        const key = normalizeItemKey(rec.itemNumber) || rec.itemNumber.trim();
        if (!groupsMap.has(key)) groupsMap.set(key, []);
        groupsMap.get(key)!.push(rec);
    }

    const sortedGroupKeys = Array.from(groupsMap.keys()).sort((a, b) => {
        const na = parseFloat(a);
        const nb = parseFloat(b);
        if (!isNaN(na) && !isNaN(nb) && na !== nb) return na - nb;
        return a.localeCompare(b);
    });

    const processedItems: Act117AItemGroup[] = [];
    const omittedItemNumbers: string[] = [];
    const missingUnitPriceItems: string[] = [];

    for (const key of sortedGroupKeys) {
        const allRecs = groupsMap.get(key) || [];
        if (allRecs.length === 0) continue;

        const firstRec = allRecs[0];
        const totalApproved = allRecs.reduce((s, r) => s + r.quantityApproved, 0);

        // Regla obligatoria: si la suma de Quantity Verified and Approved es cero, omitir completamente el ítem
        if (totalApproved <= 0) {
            omittedItemNumbers.push(formatDisplayItemNumber(firstRec.itemNumber));
            continue;
        }

        // A3: Omitir registros individuales con cantidad 0 cuando la suma del ítem sea > 0
        const positiveRecs = allRecs.filter(r => r.quantityApproved > 0);
        if (positiveRecs.length === 0) {
            omittedItemNumbers.push(formatDisplayItemNumber(firstRec.itemNumber));
            continue;
        }

        // A1: Unit Price desde Excel o desde PACT (sin inventar)
        const matchedCatalogItem = findContractItemInCatalog(
            firstRec.itemNumber,
            firstRec.specCode,
            catalog.contractItems
        );

        let unitPrice: number | undefined = firstRec.unitPrice;
        if (unitPrice === undefined && matchedCatalogItem?.unit_price !== undefined && matchedCatalogItem.unit_price !== null) {
            const p = parseFloat(String(matchedCatalogItem.unit_price));
            if (isFinite(p)) unitPrice = p;
        }

        if (unitPrice === undefined || isNaN(unitPrice)) {
            missingUnitPriceItems.push(formatDisplayItemNumber(firstRec.itemNumber));
            continue;
        }

        const displayItemNumber = formatDisplayItemNumber(
            matchedCatalogItem?.item_num || firstRec.itemNumber
        );
        const itemName = firstRec.itemName || matchedCatalogItem?.description || '';
        const itemUnit = firstRec.itemUnit || matchedCatalogItem?.unit || '';

        const totalQty = positiveRecs.reduce((s, r) => s + r.quantityApproved, 0);
        const totalAmt = roundConventional(
            positiveRecs.reduce((s, r) => s + roundConventional(r.quantityApproved * unitPrice!, 2), 0),
            2
        );
        const paged = paginateRecordsForItem(positiveRecs);

        processedItems.push({
            itemNumber: firstRec.itemNumber,
            displayItemNumber,
            itemName,
            itemUnit,
            unitPrice,
            records: positiveRecs,
            allRecordsCount: allRecs.length,
            totalQuantity: totalQty,
            totalAmount: totalAmt,
            sheetsCount: paged.length,
        });
    }

    if (missingUnitPriceItems.length > 0) {
        throw new Error(
            `Falta el Unit Price para los siguientes Item Number (no se encontró en el Excel ni en el catálogo de PACT): ${missingUnitPriceItems.join(', ')}.`
        );
    }

    if (processedItems.length === 0) {
        throw new Error('Todos los Item Number encontrados tienen cantidad total aprobada igual a cero. No hay formularios ACT-117A para generar.');
    }

    // 4. Cargar plantilla oficial ACT-117A y construir el libro Excel
    const workbook = new ExcelJS.Workbook();
    const bufferTemplate = Buffer.from(ACT117A_TEMPLATE_BASE64, 'base64');
    await workbook.xlsx.load(bufferTemplate as any);

    const templateSheet = workbook.getWorksheet(1);
    if (!templateSheet) {
        throw new Error('No se pudo cargar la plantilla oficial ACT-117A del proyecto.');
    }

    let firstSheetUsed = false;
    let totalSheets = 0;
    const summaryItemRefs: SummarySheetRowRef[] = [];

    for (const item of processedItems) {
        const pages = paginateRecordsForItem(item.records);
        const sheetNames = pages.map((_, idx) => buildSheetName(item.displayItemNumber, idx + 1, pages.length));

        for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
            const sheetName = sheetNames[pageIdx];
            let ws: ExcelJS.Worksheet;

            if (!firstSheetUsed) {
                ws = templateSheet;
                ws.name = sheetName;
                firstSheetUsed = true;
            } else {
                ws = workbook.addWorksheet(sheetName);
                await cloneWorksheetClean(templateSheet, ws);
            }

            fillWorksheetHeader(ws, {
                projectName: finalProjectName,
                projectNumber: finalProjectNumber,
                contractor: finalContractor,
                itemNo: item.displayItemNumber,
                unitPrice: item.unitPrice,
                itemDescription: item.itemName,
                itemUnit: item.itemUnit,
                certNumber: cleanCertNum,
                certDate: parsed.certDate,
                pageNum: pageIdx + 1,
                totalPages: pages.length,
            });

            fillWorksheetRows(ws, pages[pageIdx], item.unitPrice);

            applyWorksheetTotals(ws, {
                pageIdx,
                totalPages: pages.length,
                pageRecords: pages[pageIdx],
                unitPrice: item.unitPrice,
                totalItemQty: item.totalQuantity,
                totalItemAmount: item.totalAmount,
                sheetNames,
            });

            fillInspectorLegend(ws, item.records);
            ensureBordersAndPrintSetup(ws);
            totalSheets++;
        }

        summaryItemRefs.push({
            item,
            firstSheetName: sheetNames[0],
            lastSheetName: sheetNames[sheetNames.length - 1],
        });
    }

    const sumTotalAmount = roundConventional(
        processedItems.reduce((s, it) => s + it.totalAmount, 0),
        2
    );

    // 4b. Agregar worksheet aparte al final del archivo con el resumen de totales de todas las hojas ACT-117A
    buildAct117ASummaryWorksheet(workbook, {
        projectName: finalProjectName,
        projectNumber: finalProjectNumber,
        contractor: finalContractor,
        certNumber: cleanCertNum,
        certDate: parsed.certDate,
        workPerformedPeriod: parsed.workPerformedPeriod,
        totalSheets,
        sumTotalAmount,
        itemRefs: summaryItemRefs,
    });

    // 5. Ejecutar validaciones automáticas obligatorias antes de permitir descarga
    const validations = validateGeneratedWorkbookAndData(
        workbook,
        parsed,
        processedItems,
        omittedItemNumbers,
        cleanCertNum,
        parsed.certDate
    );

    const failedValidations = validations.filter(v => !v.passed);
    if (failedValidations.length > 0) {
        throw new Error(
            `Error de validación en ACT-117A: ${failedValidations.map(f => f.detail || f.label).join(' | ')}`
        );
    }

    // 6. Exportar Excel Blob
    const excelBuffer = await workbook.xlsx.writeBuffer();
    const excelBlob = new Blob([excelBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    // 7. Exportar PDF único opcional (activado por defecto)
    let pdfBlob: Blob | undefined = undefined;
    if (options.generatePdf !== false) {
        const { buildAct117AAutoPdf } = await import('./generateAct117AAutoPdf');
        pdfBlob = await buildAct117AAutoPdf({
            projectName: finalProjectName,
            projectNumber: finalProjectNumber,
            contractor: finalContractor,
            certNumber: cleanCertNum,
            certDate: parsed.certDate,
            items: processedItems,
        });
    }

    const safeCertLabel = cleanCertNum.replace(/[^a-zA-Z0-9_-]/g, '_');

    const summary: Act117ASummary = {
        certNumber: cleanCertNum,
        certDate: parsed.certDate,
        workPerformedPeriod: parsed.workPerformedPeriod,
        projectName: finalProjectName,
        projectNumber: finalProjectNumber,
        contractor: finalContractor,
        itemsFound: sortedGroupKeys.length,
        itemsProcessed: processedItems.length,
        itemsOmittedZero: omittedItemNumbers.length,
        omittedItemNumbers,
        totalSheets,
        totalAmount: sumTotalAmount,
        status: 'Completado',
        validations,
    };

    return {
        excelBlob,
        pdfBlob,
        excelFileName: `ACT-117A_Certificacion_${safeCertLabel}.xlsx`,
        pdfFileName: `ACT-117A_Certificacion_${safeCertLabel}.pdf`,
        summary,
        processedItems,
    };
}
