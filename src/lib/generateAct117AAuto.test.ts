import { describe, it, expect, vi } from 'vitest';
import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';

vi.mock('./supabase', () => ({
    supabase: {
        from: vi.fn(),
    },
}));

import {
    generateAct117AAuto,
    parseAct117ASourceExcel,
    extractPeriodEndDate,
    roundConventional,
    ProjectCatalogContext,
} from './generateAct117AAuto';

function buildTabularExcelBuffer(
    headers: string[],
    rows: any[][],
    metaRows: any[][] = []
): ArrayBuffer {
    const aoa = [...metaRows, headers, ...rows];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    return out;
}

function buildDarBlockExcelBuffer(): ArrayBuffer {
    const aoa: any[][] = [
        ['Daily Activity Report with Items'],
        ['Work Perfomed during the period from', '11/1/26', 'to', '11/30/26'],
        ['AC Number:', '230061'],
        ['Project Name:', 'Reconstrucción del Pavimento Autopista Luis A. Ferré, PR-52 Calzada Norte, Km 14.2 al 0.0'],
        [],
        ['Item Name:', 'Trainees Man Hour', 'Spec Code:', '152-001', 'Item Number:', '002.'],
        ['Record No', 'Inspector', 'Original Contract Quantity', 'Quantity Measured', 'Quantity Verified and Approved', 'STATUS', 'Administrator Review Date', 'Inspection Date'],
        ['DAR-0927', 'NORMA VEGA TAPIA', 1500, 15, 15, 'Submitted', 'Dec 2, 2026', 'Nov 4, 2026'],
        ['', '', '', 15, 15],
        [],
        ['Item Name:', 'Portland Cement Concrete Pavement 0.25 M Thick', 'Spec Code:', '501-002', 'Item Number:', '016.'],
        ['Record No', 'Inspector', 'Original Contract Quantity', 'Quantity Measured', 'Quantity Verified and Approved', 'STATUS', 'Administrator Review Date', 'Inspection Date'],
        ['DAR-0962', 'LUIS GOMEZ DAVILA', 2379, 0, 0, 'Submitted', 'Dec 9, 2026', 'Nov 14, 2026'],
        ['DAR-0963', 'LUIS GOMEZ DAVILA', 2379, 0, 0, 'Submitted', 'Dec 9, 2026', 'Nov 21, 2026'],
        ['', '', '', 0, 0],
        [],
        ['Item Name:', 'Portable Changeable Message Sign (PCMS)', 'Spec Code:', '638-047', 'Item Number:', '042.1'],
        ['Record No', 'Inspector', 'Original Contract Quantity', 'Quantity Measured', 'Quantity Verified and Approved', 'STATUS', 'Administrator Review Date', 'Inspection Date'],
        ['DAR-0934', 'JOSE FANA ANDRADE', 108, 4, 0, 'Submitted', '', 'Nov 2, 2026'],
        ['DAR-0958', 'JOSE FANA ANDRADE', 108, 4, 4, 'Submitted', 'Dec 8, 2026', 'Nov 30, 2026'],
        ['', '', '', 8, 4],
        [],
        ['Item Name:', 'Contractor Quality Control Plan', 'Spec Code:', '667-001', 'Item Number:', '051.'],
        ['Record No', 'Inspector', 'Original Contract Quantity', 'Quantity Measured', 'Quantity Verified and Approved', 'STATUS', 'Administrator Review Date', 'Inspection Date'],
        ['DAR-0958', 'JOSE FANA ANDRADE', 0, 0, 0.028571, 'Submitted', 'Dec 8, 2026', 'Nov 30, 2026'],
        ['', '', '', 0, 0.028571],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
}

const sampleCatalog: ProjectCatalogContext = {
    projectName: 'Proyecto de PACT',
    projectNumber: 'AC-230061',
    contractor: 'Del Valle Group, LLC',
    contractItems: [
        { item_num: '2', specification: '152-001', description: 'Trainees Man Hour', unit: 'Hr', unit_price: 94.0 },
        { item_num: '16', specification: '501-002', description: 'PCC Pavement', unit: 'm2', unit_price: 120.0 },
        { item_num: '42.1', specification: '638-047', description: 'PCMS', unit: 'Day', unit_price: 150.0 },
        { item_num: '51', specification: '667-001', description: 'Contractor Quality Control Plan', unit: 'LS', unit_price: 50000.0 },
    ],
};

describe('Generador automático ACT-117A desde Excel', () => {
    it('extrae correctamente la fecha final de Work Performed (sin usar fecha del sistema)', () => {
        expect(extractPeriodEndDate('December 1, 2026 to December 15, 2026')).toBe('12/15/2026');
        expect(extractPeriodEndDate('11/1/26 to 11/30/26')).toBe('11/30/2026');
    });

    it('aplica redondeo decimal convencional exacto (125.50 * 48.75 = 6118.13)', () => {
        expect(roundConventional(125.50 * 48.75, 2)).toBe(6118.13);
    });

    it('procesa un Item Number con un solo registro, decimales exactos, nombre largo de proyecto y genera Excel + PDF', async () => {
        const longName = 'Reconstrucción del Pavimento Autopista Luis A. Ferré, PR-52 Calzada Norte, Km 14.2 al 0.0';
        const buf = buildTabularExcelBuffer(
            ['Item Number', 'Work Performed', 'Inspection Date', 'Record No.', 'Inspector', 'Quantity Verified and Approved', 'Unit Price'],
            [['401.01', 'December 1, 2026 to December 15, 2026', '12/10/2026', '125', 'Carlos Pérez', 125.50, 48.75]],
            [['Project Name', longName], ['Project Number', 'AC-230061'], ['Contractor', 'Del Valle Group, LLC']]
        );

        const res = await generateAct117AAuto({
            file: buf,
            certNumber: '17',
            projectCatalog: sampleCatalog,
            generatePdf: true,
        });

        expect(res.summary.certNumber).toBe('17');
        expect(res.summary.certDate).toBe('12/15/2026');
        expect(res.summary.projectName).toBe(longName);
        expect(res.summary.itemsProcessed).toBe(1);
        expect(res.summary.totalSheets).toBe(1);
        expect(res.summary.totalAmount).toBe(6118.13);
        expect(res.summary.validations.every(v => v.passed)).toBe(true);

        // Verificar Excel con ExcelJS (hoja ACT-117A + hoja final Resumen ACT-117A)
        const outWb = new ExcelJS.Workbook();
        await outWb.xlsx.load(await res.excelBlob.arrayBuffer());
        expect(outWb.worksheets.length).toBe(2);
        const ws = outWb.worksheets[0];
        expect(ws.getCell('K6').value).toBe(longName);
        expect(ws.getCell('K6').alignment?.wrapText).toBe(true);
        expect(ws.getRow(6).height).toBeGreaterThanOrEqual(48);
        expect(ws.getCell('BW6').value).toBe('17');
        expect(ws.getCell('BW7').value).toBe('12/15/2026');
        expect(ws.getCell('C13').value).toBe('Record No.: 125 | Inspection Date: 12/10/2026');
        expect(ws.getCell('AB13').value).toBe('Carlos Pérez');
        expect(ws.getCell('BD13').value).toBe(125.5);
        expect(ws.getCell('AO7').value).toBe(48.75);
        expect((ws.getCell('BJ13').value as any).result).toBe(6118.13);

        // Verificar hoja resumen al final del libro
        const summaryWs = outWb.worksheets[1];
        expect(summaryWs.name).toBe('Resumen ACT-117A');
        expect((summaryWs.getCell('E10').value as any).formula).toBe(`'${ws.name}'!BD28`);
        expect((summaryWs.getCell('E10').value as any).result).toBe(125.5);
        expect((summaryWs.getCell('F10').value as any).formula).toBe(`'${ws.name}'!BJ28`);
        expect((summaryWs.getCell('F10').value as any).result).toBe(6118.13);
        expect((summaryWs.getCell('F11').value as any).formula).toBe('SUM(F10:F10)');
        expect((summaryWs.getCell('F11').value as any).result).toBe(6118.13);

        // Verificar PDF válido
        expect(res.pdfBlob).toBeDefined();
        const pdfDoc = await PDFDocument.load(await res.pdfBlob!.arrayBuffer());
        expect(pdfDoc.getPageCount()).toBe(1);
    });

    it('omite ítems con cantidad total cero y filas individuales en cero cuando el total es > 0 (formato DAR bloques)', async () => {
        const buf = buildDarBlockExcelBuffer();
        const res = await generateAct117AAuto({
            file: buf,
            certNumber: '18',
            projectCatalog: sampleCatalog,
            generatePdf: true,
        });

        // 4 ítems en el DAR: 002 (15), 016 (0 -> omitido), 042.1 (0 + 4 -> solo 1 fila con 4), 051 (0.028571)
        expect(res.summary.itemsFound).toBe(4);
        expect(res.summary.itemsProcessed).toBe(3);
        expect(res.summary.itemsOmittedZero).toBe(1);
        expect(res.summary.omittedItemNumbers).toEqual(['16']);
        expect(res.summary.certDate).toBe('11/30/2026');

        const item42 = res.processedItems.find(i => i.displayItemNumber === '42.1');
        expect(item42?.records.length).toBe(1);
        expect(item42?.records[0].quantityApproved).toBe(4);

        const item51 = res.processedItems.find(i => i.displayItemNumber === '51');
        expect(item51?.totalQuantity).toBe(0.028571);
        expect(item51?.totalAmount).toBe(roundConventional(0.028571 * 50000, 2));

        // Verificar hoja resumen al final con la suma de los 3 ítems procesados
        const outWb = new ExcelJS.Workbook();
        await outWb.xlsx.load(await res.excelBlob.arrayBuffer());
        expect(outWb.worksheets.length).toBe(4); // 3 hojas ACT-117A + 1 Resumen ACT-117A
        const summaryWs = outWb.worksheets[3];
        expect(summaryWs.name).toBe('Resumen ACT-117A');
        const expectedSum = roundConventional(
            15 * 94 + 4 * 150 + roundConventional(0.028571 * 50000, 2),
            2
        );
        expect((summaryWs.getCell('F13').value as any).formula).toBe('SUM(F10:F12)');
        expect((summaryWs.getCell('F13').value as any).result).toBe(expectedSum);
        expect((summaryWs.getCell('G13').value as any).result).toBe(3);
    });

    it('genera múltiples hojas consecutivas sin duplicar importes cuando un Item Number excede 15 registros', async () => {
        const rows: any[][] = [];
        for (let i = 1; i <= 32; i++) {
            rows.push([
                '401.01',
                'December 1, 2026 to December 15, 2026',
                `12/${String((i % 14) + 1).padStart(2, '0')}/2026`,
                `REC-${100 + i}`,
                i % 2 === 0 ? 'Ana López' : 'Luis Gómez',
                10.25,
                20.0,
            ]);
        }

        const buf = buildTabularExcelBuffer(
            ['item number', 'work performed', 'inspection date', 'record no', 'inspector', 'quantity verified and approved', 'unit price'],
            rows,
            [['Project Name', 'Proyecto Multi Hoja']]
        );

        const res = await generateAct117AAuto({
            file: buf,
            certNumber: '22',
            projectCatalog: sampleCatalog,
            generatePdf: true,
        });

        // 32 registros -> 15 + 15 + 2 = 3 hojas
        expect(res.summary.totalSheets).toBe(3);
        const expectedTotalQty = 32 * 10.25; // 328
        const expectedTotalAmt = 32 * roundConventional(10.25 * 20.0, 2); // 6560
        expect(res.summary.totalAmount).toBe(expectedTotalAmt);

        const outWb = new ExcelJS.Workbook();
        await outWb.xlsx.load(await res.excelBlob.arrayBuffer());
        expect(outWb.worksheets.length).toBe(4); // 3 hojas ACT-117A + 1 Resumen ACT-117A
        expect(outWb.worksheets[0].getCell('AV39').value).toBe(1);
        expect(outWb.worksheets[0].getCell('AZ39').value).toBe(3);
        expect(outWb.worksheets[0].getCell('BD30').value).toBe('Sub-Total');

        expect(outWb.worksheets[2].getCell('AV39').value).toBe(3);
        expect(outWb.worksheets[2].getCell('AZ39').value).toBe(3);
        expect(outWb.worksheets[2].getCell('BD30').value).toBe('Gran Total');
        expect((outWb.worksheets[2].getCell('BD28').value as any).result).toBe(expectedTotalQty);
        expect((outWb.worksheets[2].getCell('BJ28').value as any).result).toBe(expectedTotalAmt);

        // Verificar que la fórmula de la última hoja no tenga referencia circular consigo misma
        const lastFormula = (outWb.worksheets[2].getCell('BJ28').value as any).formula as string;
        expect(lastFormula).not.toContain(outWb.worksheets[2].name);

        // Verificar que el worksheet resumen al final referencia la hoja del Gran Total (3 de 3)
        const summaryWs = outWb.worksheets[3];
        expect(summaryWs.name).toBe('Resumen ACT-117A');
        expect((summaryWs.getCell('F10').value as any).formula).toBe(`'${outWb.worksheets[2].name}'!BJ28`);
        expect((summaryWs.getCell('F11').value as any).formula).toBe('SUM(F10:F10)');
        expect((summaryWs.getCell('F11').value as any).result).toBe(expectedTotalAmt);
        expect((summaryWs.getCell('G11').value as any).result).toBe(3);

        const pdfDoc = await PDFDocument.load(await res.pdfBlob!.arrayBuffer());
        expect(pdfDoc.getPageCount()).toBe(3);
    });

    it('reconoce columnas en diferente orden y con variaciones de mayúsculas/espacios', async () => {
        const buf = buildTabularExcelBuffer(
            ['  UNIT   PRICE ', 'Inspector', 'RECORD NO.', '  Quantity Verified & Approved ', 'inspection_date', 'WORK PERFORMED', ' item   no. '],
            [
                [12.5, 'Inspector A', 'R-10', 3.125, '2026-12-03', 'December 1, 2026 to December 15, 2026', '100'],
                [12.5, 'Inspector B', 'R-11', 2.5, '2026-12-04', 'December 1, 2026 to December 15, 2026', '100'],
            ],
            [['Project Name', 'Proyecto Orden Alterno']]
        );

        const res = await generateAct117AAuto({
            file: buf,
            certNumber: '05',
            projectCatalog: sampleCatalog,
            generatePdf: false,
        });

        expect(res.summary.itemsProcessed).toBe(1);
        expect(res.processedItems[0].records[0].inspector).toBe('Inspector A');
        expect(res.processedItems[0].records[1].inspector).toBe('Inspector B');
        expect(res.processedItems[0].records[0].inspectionDate).toBe('12/03/2026');
        expect(res.processedItems[0].records[1].inspectionDate).toBe('12/04/2026');
        expect(res.summary.certDate).toBe('12/15/2026');
    });

    it('indica exactamente qué columna falta si el Excel está incompleto', async () => {
        const buf = buildTabularExcelBuffer(
            ['Item Number', 'Inspector', 'Quantity Verified and Approved'],
            [['10', 'Juan', 5]]
        );

        await expect(parseAct117ASourceExcel(buf)).rejects.toThrow(/Record No\.|Inspection Date|Work Performed/);
    });
});
