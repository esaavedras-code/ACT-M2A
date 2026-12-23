import { describe, it, expect } from 'vitest';
import { roundedAmt, computeMosBalancesByItem, normalizeItemNumKey } from './utils';

describe('roundedAmt (Bankers Rounding)', () => {
    it('rounds standard decimals correctly', () => {
        expect(roundedAmt(2.501, 2)).toBe(2.50);
        expect(roundedAmt(2.499, 2)).toBe(2.50);
        expect(roundedAmt(2.344, 2)).toBe(2.34);
    });

    it('rounds exactly half based on previous digit (bankers rounding variant)', () => {
        // Banker's Rounding: al estar en la mitad (.5), redondea al dígito par más cercano.
        // 2.505 -> último dígito es 0 (par), se queda en 2.50.
        // 2.515 -> último dígito es 1 (impar), sube a 2.52.
        expect(roundedAmt(2.505, 2)).toBe(2.50);
        expect(roundedAmt(2.515, 2)).toBe(2.52);
    });

    it('handles negative numbers correctly', () => {
        expect(roundedAmt(-3.14159, 2)).toBe(-3.14);
        expect(roundedAmt(-2.505, 2)).toBe(-2.50);
    });

    it('handles null, undefined, and strings gracefully', () => {
        expect(roundedAmt(null)).toBe(0);
        expect(roundedAmt(undefined)).toBe(0);
        expect(roundedAmt("10.123", 2)).toBe(10.12);
        expect(roundedAmt("invalid_string")).toBe(0);
    });

    it('avoids IEEE-754 floating-point drift when summing or multiplying amounts', () => {
        expect(roundedAmt(769410.36 + 1150000, 2)).toBe(1919410.36);
        expect(roundedAmt(2968271.78 + 393876.65, 2)).toBe(3362148.43);
        expect(roundedAmt(3362148.44 + 2300000, 2)).toBe(5662148.44);
        expect(roundedAmt(5840412.09 + 108743.06, 2)).toBe(5949155.15);
        expect(roundedAmt(7644644.18 + 10248.01, 2)).toBe(7654892.19);
        expect(roundedAmt(11223866.28 + 10479.6, 2)).toBe(11234345.88);
        expect(roundedAmt(1174.3 * 9, 2)).toBe(10568.70);
        expect(roundedAmt(59.58 * 120, 2)).toBe(7149.60);
        expect(roundedAmt(0.210949 * 25000, 2)).toBe(5273.72);
        expect(roundedAmt(0.789051 * 25000, 2)).toBe(19726.28);
        expect(roundedAmt(6531.400000000001, 2)).toBe(6531.40);
        expect(roundedAmt(-0.0001, 2)).toBe(0);
        expect(roundedAmt(1e-7, 2)).toBe(0);
    });
});

describe('computeMosBalancesByItem', () => {
    it('normalizes item numbers with leading zeros', () => {
        expect(normalizeItemNumKey('017')).toBe('17');
        expect(normalizeItemNumKey(' 005 ')).toBe('5');
        expect(normalizeItemNumKey('000')).toBe('0');
        expect(normalizeItemNumKey('')).toBe('');
    });

    it('calculates remaining MOS balance and qty across certifications', () => {
        const contractItems = [
            { item_num: '17', unit_price: 74 },
            { item_num: '18', unit_price: 85 }
        ];
        const certs = [
            {
                cert_num: 1,
                excluded: false,
                items: [
                    {
                        item_num: '017',
                        has_material_on_site: true,
                        mos_invoice_total: 10000,
                        mos_unit_price: 50,
                        quantity: 0,
                        qty_from_mos: 0
                    }
                ]
            },
            {
                cert_num: 2,
                excluded: false,
                items: [
                    {
                        item_num: '17',
                        has_material_on_site: false,
                        mos_invoice_total: 0,
                        quantity: 50,
                        qty_from_mos: 50
                    }
                ]
            },
            {
                cert_num: 3,
                excluded: true,
                items: [
                    {
                        item_num: '17',
                        has_material_on_site: true,
                        mos_invoice_total: 5000,
                        mos_unit_price: 50
                    }
                ]
            }
        ];

        const result = computeMosBalancesByItem(certs, contractItems);
        expect(result['17']).toBeDefined();
        expect(result['17'].balance).toBe(7500);
        expect(result['17'].qty).toBe(150);
        expect(result['17'].mosPU).toBe(50);
        expect(result['18']).toBeUndefined();
    });

    it('omits items whose MOS balance has been fully deducted', () => {
        const contractItems = [{ item_num: '10', unit_price: 100 }];
        const certs = [
            {
                cert_num: 1,
                items: [
                    {
                        item_num: '10',
                        has_material_on_site: true,
                        mos_invoice_total: 1000,
                        mos_unit_price: 50,
                        quantity: 20
                    }
                ]
            }
        ];

        const result = computeMosBalancesByItem(certs, contractItems);
        expect(result['10']).toBeUndefined();
    });
});
