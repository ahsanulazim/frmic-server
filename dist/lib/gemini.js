import { GoogleGenAI } from "@google/genai";
import { Category } from "../models/Category.js";
import { Product } from "../models/Product.js";
let cachedClient = null;
export const DEFAULT_GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
export const getGeminiClient = () => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
        const err = new Error("GEMINI_API_KEY is not configured in server environment.");
        err.statusCode = 503;
        throw err;
    }
    if (!cachedClient) {
        cachedClient = new GoogleGenAI({ apiKey });
    }
    return cachedClient;
};
export const generateStructuredJson = async ({ prompt, systemInstruction, responseJsonSchema, model = DEFAULT_GEMINI_MODEL, }) => {
    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
            ...(systemInstruction ? { systemInstruction } : {}),
            responseMimeType: "application/json",
            responseJsonSchema,
        },
    });
    const text = response.text?.trim();
    if (!text) {
        throw new Error("AI returned an empty response.");
    }
    return JSON.parse(text);
};
export const getStoreContextSummary = async () => {
    try {
        const [categories, products] = await Promise.all([
            Category.find({ isActive: true })
                .select("name slug")
                .sort({ sortOrder: 1, name: 1 })
                .limit(20)
                .lean(),
            Product.find({ status: "published" })
                .select("title slug category regularPrice salePrice productType")
                .sort({ isFeatured: -1, createdAt: -1 })
                .limit(25)
                .lean(),
        ]);
        const catSlugMap = new Map();
        for (const c of categories) {
            catSlugMap.set(c.name.toLowerCase(), c.slug);
        }
        const categoryLines = categories.map((c) => `- ${c.name} (URL: /frames/${c.slug})`);
        const productLines = products.map((p) => {
            const price = p.salePrice ?? p.regularPrice;
            const catSlug = (typeof p.category === "string"
                ? catSlugMap.get(p.category.toLowerCase())
                : undefined) || "all";
            return `- ${p.title} (${p.productType || "Framed Poster"}, BDT ${price}, URL: /frames/${catSlug}/${p.slug})`;
        });
        return [
            "Store Brand: Framic (a custom picture frames, wall art, and framed posters store in Bangladesh).",
            categoryLines.length
                ? `Available Categories:\n${categoryLines.join("\n")}`
                : "",
            productLines.length
                ? `Sample Published Products:\n${productLines.join("\n")}`
                : "",
        ]
            .filter(Boolean)
            .join("\n\n");
    }
    catch {
        return "Store Brand: Framic (custom picture frames, wall art, and framed posters store in Bangladesh).";
    }
};
