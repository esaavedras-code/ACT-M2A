import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({
    supabase: {},
}));

import {
    classifyAttachmentType,
    formatFileSize,
    sanitizeFileName,
    buildEmailAttachmentFile,
    parseEmlContent,
    isPreviewableImage,
    isPreviewablePdf,
    isEmlFile,
    validateAttachmentSize,
    MAX_ATTACHMENT_SIZE_BYTES,
} from "./reminderAttachments";

describe("reminderAttachments", () => {
    it("clasifica correctamente dibujos, planos, emails y archivos", () => {
        expect(classifyAttachmentType("croquis.png")).toBe("drawing");
        expect(classifyAttachmentType("foto.JPG")).toBe("drawing");
        expect(classifyAttachmentType("planta_tramo.dwg")).toBe("drawing");
        expect(classifyAttachmentType("detalle.dxf")).toBe("drawing");
        expect(classifyAttachmentType("anotacion", "image/webp")).toBe("drawing");

        expect(classifyAttachmentType("respuesta.eml")).toBe("email");
        expect(classifyAttachmentType("reunion.msg")).toBe("email");
        expect(classifyAttachmentType("hilo.mbox")).toBe("email");
        expect(classifyAttachmentType("correo", "message/rfc822")).toBe("email");

        expect(classifyAttachmentType("contrato.pdf")).toBe("file");
        expect(classifyAttachmentType("certificacion.xlsx")).toBe("file");
        expect(classifyAttachmentType("carta.docx")).toBe("file");
        expect(classifyAttachmentType("respaldo.zip")).toBe("file");
    });

    it("sanitiza nombres de archivo con acentos y espacios", () => {
        expect(sanitizeFileName("Plano Sección A (Revisión 2).png")).toBe("Plano_Seccion_A_Revision_2_.png");
    });

    it("formatea tamaños de archivo correctamente", () => {
        expect(formatFileSize(500)).toBe("500 B");
        expect(formatFileSize(2048)).toBe("2.0 KB");
        expect(formatFileSize(2 * 1024 * 1024)).toBe("2.0 MB");
        expect(formatFileSize(null)).toBe("");
    });

    it("genera y parsea correctamente un archivo .eml", async () => {
        const { file, emailMeta } = buildEmailAttachmentFile({
            subject: "Aprobación de planos",
            from: "ing@ejemplo.com",
            to: "contratista@ejemplo.com",
            date: "2026-12-18 10:00",
            body: "Adjunto comentarios del plano.",
        });
        expect(file.name.endsWith(".eml")).toBe(true);
        expect(emailMeta.subject).toBe("Aprobación de planos");

        const raw = await file.text();
        const parsed = parseEmlContent(raw);
        expect(parsed.subject).toBe("Aprobación de planos");
        expect(parsed.from).toBe("ing@ejemplo.com");
        expect(parsed.to).toBe("contratista@ejemplo.com");
        expect(parsed.body).toBe("Adjunto comentarios del plano.");
    });

    it("detecta archivos previsualizables", () => {
        expect(isPreviewableImage("esquema.png")).toBe(true);
        expect(isPreviewableImage("plano.dwg")).toBe(false);
        expect(isPreviewablePdf("carta.pdf")).toBe(true);
        expect(isEmlFile("mensaje.eml")).toBe(true);
        expect(isEmlFile("mensaje.msg")).toBe(false);
    });

    it("valida límite de tamaño de 25 MB", () => {
        const okFile = new File(["hola"], "ok.txt", { type: "text/plain" });
        expect(validateAttachmentSize(okFile)).toBeNull();

        const bigFile = new File([""], "grande.pdf", { type: "application/pdf" });
        Object.defineProperty(bigFile, "size", { value: MAX_ATTACHMENT_SIZE_BYTES + 1 });
        expect(validateAttachmentSize(bigFile)).toContain("supera el límite de 25 MB");
    });
});
