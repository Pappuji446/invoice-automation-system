import { GoogleGenerativeAI } from "@google/generative-ai";

async function listModels() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error("GEMINI_API_KEY missing");
    return;
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  try {
    // Note: The SDK might not have listModels exposed cleanly in all versions
    // We'll try to fetch it via the REST endpoint directly for accuracy
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
    const data = await response.json();
    console.log("AVAILABLE MODELS:");
    data.models?.forEach((m: any) => {
      console.log(`- ${m.name} (${m.displayName})`);
    });
  } catch (err) {
    console.error("Failed to list models:", err);
  }
}

listModels();
