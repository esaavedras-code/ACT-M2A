import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from 'pdf-lib';
import type { Act117AItemGroup, Act117ARecord } from './generateAct117AAuto';
import {
    countSignificantDecimals,
    paginateRecordsForItem,
    roundConventional,
} from './generateAct117AAuto';

const PAGE_W = 792; // 11" Letter Landscape
const PAGE_H = 612; // 8.5" Letter Landscape
const MARGIN_X = 28;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 736 pt

function safePdfText(val: unknown): string {
    if (val === null || val === undefined) return '';
    return String(val)
        .replace(/[\u2010-\u2015]/g, '-')
        .replace(/\t/g, ' ')
        .replace(/\r?\n/g, ' ')
        .replace(/[^\x20-\xFF]/g, '');
}

function wrapPdfLines(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
    const clean = safePdfText(text).trim();
    if (!clean) return [''];

    const words = clean.split(/\s+/);
    const lines: string[] = [];
    let current = '';

    for (const word of words) {
        const candidate = current ? `${current} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
            current = candidate;
        } else {
            if (current) lines.push(current);
            // Si una palabra sola supera maxWidth, partir por caracteres
            if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
                let chunk = '';
                for (const ch of word) {
                    if (font.widthOfTextAtSize(chunk + ch, fontSize) <= maxWidth) {
                        chunk += ch;
                    } else {
                        if (chunk) lines.push(chunk);
                        chunk = ch;
                    }
                }
                current = chunk;
            } else {
                current = word;
            }
        }
    }
    if (current) lines.push(current);
    return lines.length > 0 ? lines : [''];
}

function formatMoney(val: number): string {
    const r = roundConventional(val, 2);
    const abs = Math.abs(r).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
    return r < 0 ? `($${abs})` : `$${abs}`;
}

function formatExactQty(val: number): string {
    const dec = countSignificantDecimals(val);
    return val.toLocaleString('en-US', {
        minimumFractionDigits: dec,
        maximumFractionDigits: Math.max(dec, 0),
    });
}

function drawRect(page: PDFPage, x: number, topY: number, w: number, h: number, borderWidth = 0.6) {
    page.drawRectangle({
        x,
        y: PAGE_H - topY - h,
        width: w,
        height: h,
        borderColor: rgb(0, 0, 0),
        borderWidth,
    });
}

function drawLine(page: PDFPage, x1: number, topY1: number, x2: number, topY2: number, thickness = 0.6) {
    page.drawLine({
        start: { x: x1, y: PAGE_H - topY1 },
        end: { x: x2, y: PAGE_H - topY2 },
        thickness,
        color: rgb(0, 0, 0),
    });
}

function drawSingleText(
    page: PDFPage,
    text: string,
    x: number,
    topY: number,
    font: PDFFont,
    size: number,
    opts: { align?: 'left' | 'center' | 'right'; width?: number } = {}
) {
    const clean = safePdfText(text);
    if (!clean) return;
    const textW = font.widthOfTextAtSize(clean, size);
    let drawX = x;
    if (opts.align === 'center' && opts.width !== undefined) {
        drawX = x + (opts.width - textW) / 2;
    } else if (opts.align === 'right' && opts.width !== undefined) {
        drawX = x + opts.width - textW;
    }
    page.drawText(clean, {
        x: drawX,
        y: PAGE_H - topY,
        size,
        font,
        color: rgb(0, 0, 0),
    });
}

export async function buildAct117AAutoPdf(params: {
    projectName: string;
    projectNumber: string;
    contractor: string;
    certNumber: string;
    certDate: string;
    items: Act117AItemGroup[];
}): Promise<Blob> {
    const pdfDoc = await PDFDocument.create();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    for (const item of params.items) {
        const pages = paginateRecordsForItem(item.records);
        const totalPages = pages.length;

        const uniqueInspectors: string[] = [];
        for (const r of item.records) {
            const name = (r.inspector || '').trim();
            if (name && !uniqueInspectors.some(u => u.toLowerCase() === name.toLowerCase())) {
                uniqueInspectors.push(name);
            }
        }

        for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
            const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
            const pageRecords: Act117ARecord[] = pages[pageIdx];

            // 1. Encabezado institucional
            drawSingleText(page, 'Government of Puerto Rico', MARGIN_X, 26, font, 8.5, {
                align: 'center',
                width: CONTENT_W,
            });
            drawSingleText(page, 'ACT-117A', MARGIN_X, 26, fontBold, 9, {
                align: 'right',
                width: CONTENT_W,
            });
            drawSingleText(page, 'Department of Transportation and Public Works', MARGIN_X, 37, font, 8.5, {
                align: 'center',
                width: CONTENT_W,
            });
            drawSingleText(page, '(6/09)', MARGIN_X, 37, font, 8.5, {
                align: 'right',
                width: CONTENT_W,
            });
            drawSingleText(page, 'HIGHWAY AND TRANSPORTATION AUTHORITY', MARGIN_X, 48, font, 8.5, {
                align: 'center',
                width: CONTENT_W,
            });
            drawSingleText(page, 'ITEM CERTIFICATION WORKSHEET', MARGIN_X, 64, fontBold, 10, {
                align: 'center',
                width: CONTENT_W,
            });

            // 2. Bloque de metadatos (filas 6-8) con altura adaptable para Project Name y Item Description
            const col1LabelX = MARGIN_X;
            const col1ValX = MARGIN_X + 86;
            const col1ValW = 210;

            const col2LabelX = col1ValX + col1ValW + 6;
            const col2ValX = col2LabelX + 82;
            const col2ValW = 100;

            const col3LabelX = col2ValX + col2ValW + 6;
            const col3ValX = col3LabelX + 64;
            const col3ValW = MARGIN_X + CONTENT_W - col3ValX;

            const projNameLines = wrapPdfLines(params.projectName, font, 8, col1ValW - 8);
            const row6H = Math.max(20, projNameLines.length * 10 + 8);

            const row7H = 18;

            const descValW = MARGIN_X + CONTENT_W - col2ValX;
            const itemDescLines = wrapPdfLines(item.itemName || '', font, 8, descValW - 8);
            const contractorLines = wrapPdfLines(params.contractor || '', font, 8, col1ValW - 8);
            const row8H = Math.max(20, Math.max(itemDescLines.length, contractorLines.length) * 10 + 8);

            let cursorY = 74;

            // Fila 6
            drawRect(page, col1LabelX, cursorY, 86, row6H, 0.6);
            drawRect(page, col1ValX, cursorY, col1ValW, row6H, 0.6);
            drawSingleText(page, '1   Project Name', col1LabelX + 4, cursorY + 12, font, 7.5);
            projNameLines.forEach((ln, idx) => {
                drawSingleText(page, ln, col1ValX + 4, cursorY + 11 + idx * 10, font, 8);
            });

            drawRect(page, col2LabelX, cursorY, 82, row6H, 0.6);
            drawRect(page, col2ValX, cursorY, col2ValW, row6H, 0.6);
            drawSingleText(page, '4*  Item No.', col2LabelX + 4, cursorY + 12, font, 7.5);
            drawSingleText(page, item.displayItemNumber, col2ValX, cursorY + 12, fontBold, 8.5, {
                align: 'center',
                width: col2ValW,
            });

            // Item Unit + Cert Num en columna derecha
            const unitBoxW = 105;
            drawRect(page, col3LabelX, cursorY, 56, row6H, 0.6);
            drawRect(page, col3LabelX + 56, cursorY, 46, row6H, 0.6);
            drawSingleText(page, '7* Item Unit', col3LabelX + 3, cursorY + 12, font, 7);
            drawSingleText(page, item.itemUnit, col3LabelX + 56, cursorY + 12, font, 8, {
                align: 'center',
                width: 46,
            });

            const certLabelX = col3LabelX + 104;
            const certLabelW = 58;
            const certValX = certLabelX + certLabelW;
            const certValW = MARGIN_X + CONTENT_W - certValX;
            drawRect(page, certLabelX, cursorY, certLabelW, row6H, 0.6);
            drawRect(page, certValX, cursorY, certValW, row6H, 0.6);
            drawSingleText(page, '8* Cert. Num.', certLabelX + 3, cursorY + 12, font, 7);
            drawSingleText(page, params.certNumber, certValX, cursorY + 12, fontBold, 8.5, {
                align: 'center',
                width: certValW,
            });

            cursorY += row6H;

            // Fila 7
            drawRect(page, col1LabelX, cursorY, 86, row7H, 0.6);
            drawRect(page, col1ValX, cursorY, col1ValW, row7H, 0.6);
            drawSingleText(page, '2*  Project Number', col1LabelX + 4, cursorY + 12, font, 7.5);
            drawSingleText(page, params.projectNumber, col1ValX + 4, cursorY + 12, font, 8);

            drawRect(page, col2LabelX, cursorY, 82, row7H, 0.6);
            drawRect(page, col2ValX, cursorY, col2ValW, row7H, 0.6);
            drawSingleText(page, '5*  Unit Price', col2LabelX + 4, cursorY + 12, font, 7.5);
            drawSingleText(page, formatMoney(item.unitPrice), col2ValX, cursorY + 12, font, 8, {
                align: 'right',
                width: col2ValW - 4,
            });

            drawRect(page, certLabelX, cursorY, certLabelW, row7H, 0.6);
            drawRect(page, certValX, cursorY, certValW, row7H, 0.6);
            drawSingleText(page, '9* Cert. Date', certLabelX + 3, cursorY + 12, font, 7);
            drawSingleText(page, params.certDate, certValX, cursorY + 12, font, 8, {
                align: 'center',
                width: certValW,
            });

            cursorY += row7H;

            // Fila 8
            drawRect(page, col1LabelX, cursorY, 86, row8H, 0.6);
            drawRect(page, col1ValX, cursorY, col1ValW, row8H, 0.6);
            drawSingleText(page, '3*  Contractor', col1LabelX + 4, cursorY + 12, font, 7.5);
            contractorLines.forEach((ln, idx) => {
                drawSingleText(page, ln, col1ValX + 4, cursorY + 11 + idx * 10, font, 8);
            });

            drawRect(page, col2LabelX, cursorY, 82, row8H, 0.6);
            drawRect(page, col2ValX, cursorY, descValW, row8H, 0.6);
            drawSingleText(page, '6*  Item Description', col2LabelX + 4, cursorY + 12, font, 7.5);
            itemDescLines.forEach((ln, idx) => {
                drawSingleText(page, ln, col2ValX + 4, cursorY + 11 + idx * 10, font, 8);
            });

            cursorY += row8H + 8;

            // 3. Tabla principal (10*..14*)
            const wLoc = 225;
            const wCalc = 225;
            const wQty = 75;
            const wAmt = 85;
            const wRefInsp = 42;
            const wRefDate = 48;
            const wRefPage = CONTENT_W - (wLoc + wCalc + wQty + wAmt + wRefInsp + wRefDate);
            const wRefTotal = wRefInsp + wRefDate + wRefPage;

            const xLoc = MARGIN_X;
            const xCalc = xLoc + wLoc;
            const xQty = xCalc + wCalc;
            const xAmt = xQty + wQty;
            const xRef = xAmt + wAmt;
            const xRefDate = xRef + wRefInsp;
            const xRefPage = xRefDate + wRefDate;

            // Cabecera números 10*..14*
            const numHdrH = 12;
            drawRect(page, xLoc, cursorY, wLoc, numHdrH, 0.6);
            drawRect(page, xCalc, cursorY, wCalc, numHdrH, 0.6);
            drawRect(page, xQty, cursorY, wQty, numHdrH, 0.6);
            drawRect(page, xAmt, cursorY, wAmt, numHdrH, 0.6);
            drawRect(page, xRef, cursorY, wRefTotal, numHdrH, 0.6);

            drawSingleText(page, '10*', xLoc, cursorY + 9, font, 7.5, { align: 'center', width: wLoc });
            drawSingleText(page, '11*', xCalc, cursorY + 9, font, 7.5, { align: 'center', width: wCalc });
            drawSingleText(page, '12*', xQty, cursorY + 9, font, 7.5, { align: 'center', width: wQty });
            drawSingleText(page, '13*', xAmt, cursorY + 9, font, 7.5, { align: 'center', width: wAmt });
            drawSingleText(page, '14*', xRef, cursorY + 9, font, 7.5, { align: 'center', width: wRefTotal });

            cursorY += numHdrH;

            // Cabecera nombres de columna
            const colHdrH = 22;
            drawRect(page, xLoc, cursorY, wLoc, colHdrH, 0.8);
            drawRect(page, xCalc, cursorY, wCalc, colHdrH, 0.8);
            drawRect(page, xQty, cursorY, wQty, colHdrH, 0.8);
            drawRect(page, xAmt, cursorY, wAmt, colHdrH, 0.8);
            drawRect(page, xRef, cursorY, wRefTotal, colHdrH, 0.8);

            drawSingleText(page, 'Location', xLoc, cursorY + 14, fontBold, 8.5, { align: 'center', width: wLoc });
            drawSingleText(page, 'Calculations', xCalc, cursorY + 14, fontBold, 8.5, { align: 'center', width: wCalc });
            drawSingleText(page, 'Quantity', xQty, cursorY + 14, fontBold, 8.5, { align: 'center', width: wQty });
            drawSingleText(page, 'Amount', xAmt, cursorY + 14, fontBold, 8.5, { align: 'center', width: wAmt });

            drawLine(page, xRef, cursorY + 11, xRef + wRefTotal, cursorY + 11, 0.6);
            drawLine(page, xRefDate, cursorY + 11, xRefDate, cursorY + colHdrH, 0.6);
            drawLine(page, xRefPage, cursorY + 11, xRefPage, cursorY + colHdrH, 0.6);
            drawSingleText(page, 'References', xRef, cursorY + 8.5, fontBold, 7.5, { align: 'center', width: wRefTotal });
            drawSingleText(page, 'Insp.', xRef, cursorY + 19, font, 7, { align: 'center', width: wRefInsp });
            drawSingleText(page, 'Date', xRefDate, cursorY + 19, font, 7, { align: 'center', width: wRefDate });
            drawSingleText(page, 'Page', xRefPage, cursorY + 19, font, 7, { align: 'center', width: wRefPage });

            cursorY += colHdrH;

            // Calcular alturas para las 15 filas sin desbordar el espacio disponible antes del pie (y=470)
            const footerReservedY = 472;
            const availableForRows = Math.max(210, footerReservedY - cursorY);
            const rowHeights: number[] = [];
            const rowWrapped: Array<{ locLines: string[]; calcLines: string[] }> = [];

            for (let i = 0; i < 15; i++) {
                const rec = pageRecords[i];
                if (!rec) {
                    rowWrapped.push({ locLines: [''], calcLines: [''] });
                    rowHeights.push(15);
                } else {
                    const locTxt = `Record No.: ${rec.recordNo} | Inspection Date: ${rec.inspectionDate}`;
                    const calcTxt = rec.inspector || '';
                    const locLines = wrapPdfLines(locTxt, font, 7.5, wLoc - 8);
                    const calcLines = wrapPdfLines(calcTxt, font, 7.5, wCalc - 8);
                    const maxL = Math.max(locLines.length, calcLines.length);
                    rowWrapped.push({ locLines, calcLines });
                    rowHeights.push(Math.max(15, maxL * 9.5 + 5));
                }
            }

            // Ajustar ligeramente si la suma excede availableForRows (manteniendo legibilidad)
            const totalRowsH = rowHeights.reduce((a, b) => a + b, 0);
            if (totalRowsH > availableForRows) {
                const emptyIndices = rowHeights
                    .map((h, idx) => (!pageRecords[idx] ? idx : -1))
                    .filter(idx => idx !== -1);
                if (emptyIndices.length > 0) {
                    const excess = totalRowsH - availableForRows;
                    const reduceEach = Math.min(6, excess / emptyIndices.length);
                    emptyIndices.forEach(idx => {
                        rowHeights[idx] = Math.max(9, rowHeights[idx] - reduceEach);
                    });
                }
            }

            // Dibujar las 15 filas de datos
            for (let i = 0; i < 15; i++) {
                const rh = rowHeights[i];
                const rec = pageRecords[i];

                drawRect(page, xLoc, cursorY, wLoc, rh, 0.5);
                drawRect(page, xCalc, cursorY, wCalc, rh, 0.5);
                drawRect(page, xQty, cursorY, wQty, rh, 0.5);
                drawRect(page, xAmt, cursorY, wAmt, rh, 0.5);
                drawRect(page, xRef, cursorY, wRefInsp, rh, 0.5);
                drawRect(page, xRefDate, cursorY, wRefDate, rh, 0.5);
                drawRect(page, xRefPage, cursorY, wRefPage, rh, 0.5);

                if (rec) {
                    const { locLines, calcLines } = rowWrapped[i];
                    locLines.forEach((ln, idx) => {
                        drawSingleText(page, ln, xLoc + 4, cursorY + 10 + idx * 9.5, font, 7.5);
                    });
                    calcLines.forEach((ln, idx) => {
                        drawSingleText(page, ln, xCalc + 4, cursorY + 10 + idx * 9.5, font, 7.5);
                    });
                    drawSingleText(page, formatExactQty(rec.quantityApproved), xQty, cursorY + 10, fontBold, 7.5, {
                        align: 'right',
                        width: wQty - 4,
                    });
                    const amt = roundConventional(rec.quantityApproved * item.unitPrice, 2);
                    drawSingleText(page, formatMoney(amt), xAmt, cursorY + 10, font, 7.5, {
                        align: 'right',
                        width: wAmt - 4,
                    });
                }

                cursorY += rh;
            }

            // 4. Fila de Totales (15* y 16*)
            const totalBoxH = 18;
            const pageQty = pageRecords.reduce((s, r) => s + r.quantityApproved, 0);
            const pageAmt = roundConventional(
                pageRecords.reduce((s, r) => s + roundConventional(r.quantityApproved * item.unitPrice, 2), 0),
                2
            );

            let displayTotalQty = pageQty;
            let displayTotalAmt = pageAmt;
            let totalLabel = 'Total';

            if (totalPages > 1) {
                if (pageIdx < totalPages - 1) {
                    totalLabel = 'Sub-Total';
                } else {
                    totalLabel = 'Gran Total';
                    displayTotalQty = item.totalQuantity;
                    displayTotalAmt = item.totalAmount;
                }
            }

            drawRect(page, xQty, cursorY, wQty, totalBoxH, 0.8);
            drawRect(page, xAmt, cursorY, wAmt, totalBoxH, 0.8);
            drawRect(page, xRef, cursorY, wRefTotal, totalBoxH, 0.8);

            drawSingleText(page, formatExactQty(displayTotalQty), xQty, cursorY + 12, fontBold, 8, {
                align: 'right',
                width: wQty - 4,
            });
            drawSingleText(page, formatMoney(displayTotalAmt), xAmt, cursorY + 12, fontBold, 8, {
                align: 'right',
                width: wAmt - 4,
            });

            drawSingleText(page, `15*  ${totalLabel}`, xQty, cursorY + totalBoxH + 10, fontBold, 7.5, {
                align: 'center',
                width: wQty,
            });
            drawSingleText(page, `16*  ${totalLabel}`, xAmt, cursorY + totalBoxH + 10, fontBold, 7.5, {
                align: 'center',
                width: wAmt,
            });

            // 5. Bloque inferior: 20* Inspector (Insp.) y cuadros 17*, 18*, 19*
            const bottomTop = cursorY + 6;
            drawSingleText(page, '20*  Inspector (Insp.)', xLoc + 4, bottomTop + 10, font, 7.5);
            const letters = ['a.', 'b.', 'c.', 'd.', 'e.', 'f.', 'g.', 'h.', 'i.', 'j.'];
            letters.forEach((lt, idx) => {
                const ly = bottomTop + 10 + idx * 10;
                drawSingleText(page, lt, xLoc + 104, ly, font, 7.5);
                const inspName = uniqueInspectors[idx] || '';
                if (inspName) {
                    drawSingleText(page, inspName, xLoc + 118, ly, font, 7.5);
                }
                drawLine(page, xLoc + 116, ly + 1.5, xLoc + 330, ly + 1.5, 0.4);
            });

            // Cajas 17*, 18*, 19*
            const chkTop = bottomTop + 34;
            const chkW = 54;
            drawRect(page, xAmt - 30, chkTop, chkW, 24, 0.6);
            drawSingleText(page, '17* Mnf. Cert.', xAmt - 28, chkTop + 9, font, 6.5);
            drawSingleText(page, 'Yes   N/A', xAmt - 28, chkTop + 19, font, 6.5);

            drawRect(page, xAmt + 28, chkTop, chkW, 24, 0.6);
            drawSingleText(page, '18* Samples', xAmt + 30, chkTop + 9, font, 6.5);
            drawSingleText(page, 'Req.  Taken', xAmt + 30, chkTop + 19, font, 6.5);

            drawRect(page, xAmt + 86, chkTop, chkW, 24, 0.6);
            drawSingleText(page, '19* Shop Dwg.', xAmt + 88, chkTop + 9, font, 6.5);
            drawSingleText(page, 'Yes   N/A', xAmt + 88, chkTop + 19, font, 6.5);

            // Pie de página: Page X of Y
            drawSingleText(
                page,
                `Page   ${pageIdx + 1}   of   ${totalPages}`,
                MARGIN_X,
                PAGE_H - 22,
                fontBold,
                8.5,
                { align: 'center', width: CONTENT_W }
            );
        }
    }

    const pdfBytes = await pdfDoc.save();
    return new Blob([pdfBytes as any], { type: 'application/pdf' });
}
