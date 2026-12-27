import { Type } from "@google/genai";
import { generateStructuredJson, getStoreContextSummary, } from "../lib/gemini.js";
export const clarifyPrompt = async (req, res, next) => {
    try {
        const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
        const feature = typeof req.body?.feature === "string" ? req.body.feature.trim() : "general";
        if (!prompt) {
            res.status(400).json({ message: "Prompt is required" });
            return;
        }
        const systemInstruction = [
            "You are Framic's global AI assistant inside an e-commerce admin dashboard (Framic sells picture frames, wall art, and framed posters in Bangladesh).",
            "Before generating final content, analyze the user's request for any missing details or ambiguity (such as language preference: English/Bangla/Banglish, target audience, tone, article angle, or whether to feature specific products).",
            "Ask 2 to 4 concise, high-value clarifying questions only if helpful. Provide 2 to 4 quick-select options for each question when appropriate, plus 2 to 3 practical suggestions to make the output better.",
            "If the user's prompt is already completely detailed and unambiguous, set needsClarification to false and return an empty questions array while still offering helpful suggestions.",
        ].join(" ");
        const userPrompt = `Feature context: ${feature}\nUser request: "${prompt}"`;
        const result = await generateStructuredJson({
            prompt: userPrompt,
            systemInstruction,
            responseJsonSchema: {
                type: Type.OBJECT,
                properties: {
                    needsClarification: { type: Type.BOOLEAN },
                    detectedIntent: { type: Type.STRING },
                    questions: {
                        type: Type.ARRAY,
                        items: {
                            type: Type.OBJECT,
                            properties: {
                                id: { type: Type.STRING },
                                question: { type: Type.STRING },
                                options: {
                                    type: Type.ARRAY,
                                    items: { type: Type.STRING },
                                },
                                placeholder: { type: Type.STRING },
                            },
                            required: ["id", "question", "options", "placeholder"],
                        },
                    },
                    suggestions: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                    },
                },
                required: [
                    "needsClarification",
                    "detectedIntent",
                    "questions",
                    "suggestions",
                ],
            },
        });
        res.status(200).json(result);
    }
    catch (error) {
        next(error);
    }
};
export const generateBlogDraft = async (req, res, next) => {
    try {
        const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
        if (!prompt) {
            res.status(400).json({ message: "Prompt is required" });
            return;
        }
        const tone = typeof req.body?.tone === "string" && req.body.tone.trim()
            ? req.body.tone.trim()
            : "Helpful & Engaging";
        const language = typeof req.body?.language === "string" && req.body.language.trim()
            ? req.body.language.trim()
            : "English";
        const length = typeof req.body?.length === "string" && req.body.length.trim()
            ? req.body.length.trim()
            : "Medium (600-900 words)";
        const includeStoreContext = req.body?.includeStoreContext !== false;
        const answers = Array.isArray(req.body?.answers) ? req.body.answers : [];
        const storeContext = includeStoreContext
            ? await getStoreContextSummary()
            : "";
        const answersBlock = answers.length > 0
            ? `User's clarifications:\n${answers
                .map((a) => `- Q: ${a.question || ""}\n  A: ${a.answer || ""}`)
                .join("\n")}`
            : "";
        const systemInstruction = [
            "You are an expert content writer and SEO specialist for Framic.",
            "Write well-structured, authentic, reader-friendly blog posts.",
            "Format `content` as clean semantic HTML suitable for a Tiptap rich text editor using only: <h2>, <h3>, <p>, <ul>, <ol>, <li>, <strong>, <em>, <blockquote>, <a href=\"...\">.",
            "Do NOT include <h1>, <html>, <body>, <style>, or <script> tags in `content`.",
            "If store context is provided and relevant, naturally recommend 1-3 products or categories with internal links using the exact relative URLs provided (e.g., <a href=\"/frames/...\">Product Name</a>). Never invent fake URLs.",
        ].join(" ");
        const fullPrompt = [
            `Topic / Prompt: ${prompt}`,
            `Language: ${language}`,
            `Tone: ${tone}`,
            `Target Length: ${length}`,
            answersBlock,
            storeContext ? `Store Context:\n${storeContext}` : "",
        ]
            .filter(Boolean)
            .join("\n\n");
        const draft = await generateStructuredJson({
            prompt: fullPrompt,
            systemInstruction,
            responseJsonSchema: {
                type: Type.OBJECT,
                properties: {
                    title: { type: Type.STRING },
                    slugSuggestion: { type: Type.STRING },
                    excerpt: { type: Type.STRING },
                    content: { type: Type.STRING },
                    tags: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                    },
                    suggestedCategoryName: { type: Type.STRING },
                    seo: {
                        type: Type.OBJECT,
                        properties: {
                            metaTitle: { type: Type.STRING },
                            metaDescription: { type: Type.STRING },
                        },
                        required: ["metaTitle", "metaDescription"],
                    },
                },
                required: [
                    "title",
                    "slugSuggestion",
                    "excerpt",
                    "content",
                    "tags",
                    "suggestedCategoryName",
                    "seo",
                ],
            },
        });
        res.status(200).json({ draft });
    }
    catch (error) {
        next(error);
    }
};
export const improveBlogContent = async (req, res, next) => {
    try {
        const content = typeof req.body?.content === "string" ? req.body.content.trim() : "";
        const action = typeof req.body?.action === "string" ? req.body.action.trim() : "rewrite";
        const instructions = typeof req.body?.instructions === "string"
            ? req.body.instructions.trim()
            : "";
        if (!content) {
            res.status(400).json({ message: "Content is required" });
            return;
        }
        const actionMap = {
            rewrite: "Rewrite and polish the article to make it clearer, smoother, and more engaging while preserving its meaning.",
            expand: "Expand the article with more helpful details, examples, and practical tips while keeping the same structure.",
            shorten: "Condense the article to be more concise and punchy without losing key points.",
            fix_grammar: "Fix all grammar, spelling, and punctuation issues while keeping the original wording and tone.",
        };
        const systemInstruction = [
            "You are an expert editor. Return clean semantic HTML using only <h2>, <h3>, <p>, <ul>, <ol>, <li>, <strong>, <em>, <blockquote>, <a>.",
            "Preserve existing valid links and <img> tags if present.",
        ].join(" ");
        const prompt = [
            `Task: ${actionMap[action] || actionMap.rewrite}`,
            instructions ? `Additional instructions: ${instructions}` : "",
            `HTML Content:\n${content}`,
        ]
            .filter(Boolean)
            .join("\n\n");
        const result = await generateStructuredJson({
            prompt,
            systemInstruction,
            responseJsonSchema: {
                type: Type.OBJECT,
                properties: {
                    content: { type: Type.STRING },
                },
                required: ["content"],
            },
        });
        res.status(200).json(result);
    }
    catch (error) {
        next(error);
    }
};
export const generateBlogSeo = async (req, res, next) => {
    try {
        const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
        const content = typeof req.body?.content === "string" ? req.body.content.trim() : "";
        if (!title && !content) {
            res.status(400).json({ message: "Title or content is required" });
            return;
        }
        const systemInstruction = "You are an SEO specialist. Generate a concise excerpt (1-2 sentences), 4-6 relevant tags, an SEO metaTitle (max 60 chars), and metaDescription (max 155 chars) matching the article's language.";
        const result = await generateStructuredJson({
            prompt: `Title: ${title}\n\nContent:\n${content.slice(0, 6000)}`,
            systemInstruction,
            responseJsonSchema: {
                type: Type.OBJECT,
                properties: {
                    excerpt: { type: Type.STRING },
                    tags: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                    },
                    metaTitle: { type: Type.STRING },
                    metaDescription: { type: Type.STRING },
                },
                required: ["excerpt", "tags", "metaTitle", "metaDescription"],
            },
        });
        res.status(200).json(result);
    }
    catch (error) {
        next(error);
    }
};
