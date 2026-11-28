// Marry Me — Supabase Edge Function: parse-meal
// Accepts Korean natural-language text or voice audio (base64) and returns structured meal items via Gemini API.
// Required Supabase Secret: GEMINI_API_KEY (from https://aistudio.google.com/apikey)
// Optional Secrets: GEMINI_MODEL (default: gemini-2.5-flash), AI_DAILY_LIMIT (default: 30)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const DAILY_LIMIT = Math.max(1, Number(Deno.env.get("AI_DAILY_LIMIT") || "30"));
const PREFERRED_MODEL = (Deno.env.get("GEMINI_MODEL") || "").trim();
const DEFAULT_MODEL = PREFERRED_MODEL || "gemini-3.8-flash";

async function discoverFlashModels(apiKey: string): Promise<string[]> {
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
    if (!res.ok) return [];
    const data = await res.json();
    const list: Array<{ name?: string; supportedGenerationMethods?: string[] }> = Array.isArray(data?.models) ? data.models : [];
    return list
      .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
      .map((m) => String(m.name || "").replace(/^models\//, ""))
      .filter((name) => /flash/i.test(name) && !/image|tts|audio-only|vision/i.test(name))
      .sort()
      .reverse()
      .slice(0, 3);
  } catch {
    return [];
  }
}

const rateMap = new Map<string, number>();

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" },
  });
}

function todayKey() {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

interface FoodHint {
  name: string;
  unit: string;
  kcal: number;
  p: number;
  c: number;
  f: number;
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonRes({ error: "POST 요청만 지원합니다." }, 405);
  }

  const geminiKey = (Deno.env.get("GEMINI_API_KEY") || "").trim();
  if (!geminiKey) {
    return jsonRes({ error: "서버에 GEMINI_API_KEY가 설정되지 않았어요." }, 500);
  }

  let payload: {
    token?: string;
    text?: string;
    audioBase64?: string;
    mimeType?: string;
    defaultMeal?: string;
    foods?: FoodHint[];
  };
  try {
    payload = await req.json();
  } catch {
    return jsonRes({ error: "잘못된 요청 형식이에요." }, 400);
  }

  const token = String(payload.token || "").trim();
  if (!token) {
    return jsonRes({ error: "로그인이 필요해요." }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: sessionRow, error: sessErr } = await admin
    .from("member_sessions")
    .select("member_id")
    .eq("token", token)
    .maybeSingle();

  if (sessErr || !sessionRow?.member_id) {
    return jsonRes({ error: "세션이 만료되었어요. 다시 로그인해 주세요." }, 401);
  }

  const memberId = String(sessionRow.member_id);
  const rKey = `${memberId}:${todayKey()}`;
  const used = rateMap.get(rKey) || 0;
  if (used >= DAILY_LIMIT) {
    return jsonRes({ error: `오늘 AI 기록 한도(${DAILY_LIMIT}회)를 모두 사용했어요.` }, 429);
  }

  const text = String(payload.text || "").trim().slice(0, 500);
  const audioBase64 = String(payload.audioBase64 || "").trim();
  const mimeType = String(payload.mimeType || "audio/webm").split(";")[0].trim();
  const defaultMeal = ["b", "l", "d", "s"].includes(String(payload.defaultMeal))
    ? String(payload.defaultMeal)
    : "l";

  if (!text && !audioBase64) {
    return jsonRes({ error: "먹은 내용을 입력하거나 음성으로 말해 주세요." }, 400);
  }
  if (audioBase64.length > 4_000_000) {
    return jsonRes({ error: "음성 길이가 너무 길어요. 20초 이내로 짧게 말해 주세요." }, 400);
  }

  const foodsList = Array.isArray(payload.foods) ? payload.foods.slice(0, 30) : [];
  const foodsContext = foodsList.length
    ? foodsList
        .map((f) => `- ${f.name} (${f.unit}): ${f.kcal}kcal, 단백질 ${f.p}g, 탄수화물 ${f.c}g, 지방 ${f.f}g`)
        .join("\n")
    : "(저장된 음식 없음)";

  const systemPrompt = `당신은 한국어 다이어트 식단 분석기입니다.
사용자가 말하거나 입력한 내용을 분석해서 아래 JSON 형식으로만 답하세요. 마크다운이나 설명은 절대 붙이지 마세요.

반환 JSON 형식:
{
  "transcript": "입력 또는 인식된 한국어 문장",
  "items": [
    { "meal": "b|l|d|s", "name": "음식명", "label": "분량", "kcal": 숫자, "p": 숫자, "c": 숫자, "f": 숫자 }
  ]
}

규칙:
1. meal은 반드시 "b"(아침), "l"(점심), "d"(저녁), "s"(간식) 중 하나입니다. 끼니 언급이 없으면 "${defaultMeal}"을 쓰세요.
2. 아래 "사용자 저장 음식"에 해당하는 음식이면 그 영양성분을 기준으로 수량에 맞게 계산하세요.
3. 저장 목록에 없는 일반 한국 음식/간식/음료는 한국 1인분 기준 칼로리와 탄단지를 현실적으로 추정하세요.
4. "반 그릇", "2팩", "1개" 같은 분량 표현을 label과 영양성분에 반영하세요.
5. 음성이 없으면 transcript에 입력 텍스트를 그대로 넣으세요.

사용자 저장 음식:
${foodsContext}`;

  const parts: Array<Record<string, unknown>> = [];
  if (audioBase64) {
    parts.push({
      inlineData: {
        mimeType,
        data: audioBase64,
      },
    });
    parts.push({
      text: text
        ? `음성과 함께 전달된 메모: ${text}\n위 음성을 듣고 먹은 음식을 JSON으로 분석해 주세요.`
        : "위 음성을 듣고 먹은 음식을 한국어 식단 JSON으로 분석해 주세요.",
    });
  } else {
    parts.push({ text: `먹은 내용: ${text}` });
  }

  const baseGenConfig: Record<string, unknown> = {
    temperature: 0.2,
    maxOutputTokens: 1024,
    responseMimeType: "application/json",
  };

  let lastStatus = 502;
  let lastReason = "";
  const tried = new Set<string>();
  const queue = [DEFAULT_MODEL];
  let discovered = false;

  while (queue.length > 0) {
    const model = queue.shift()!;
    if (!model || tried.has(model)) continue;
    tried.add(model);

    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
    const makeBody = (disableThink: boolean) => ({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts }],
      generationConfig: disableThink
        ? { ...baseGenConfig, thinkingConfig: { thinkingBudget: 0 } }
        : baseGenConfig,
    });

    const callOnce = async (disableThink: boolean) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 12000);
      try {
        return await fetch(geminiUrl, {
          method: "POST",
          signal: ctrl.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(makeBody(disableThink)),
        });
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      let gRes = await callOnce(true);
      if (!gRes.ok && gRes.status === 400) {
        gRes = await callOnce(false);
      }

      if (!gRes.ok) {
        lastStatus = gRes.status;
        const errBody = await gRes.text();
        console.error(`Gemini error (${model}, ${gRes.status}):`, errBody);
        try {
          const ej = JSON.parse(errBody);
          lastReason = String(ej?.error?.message || "").slice(0, 140);
        } catch {
          lastReason = errBody.slice(0, 140);
        }
        if (gRes.status === 404 && !discovered) {
          discovered = true;
          const liveModels = await discoverFlashModels(geminiKey);
          for (const lm of liveModels) {
            if (!tried.has(lm)) queue.push(lm);
          }
          continue;
        }
        if (gRes.status === 429 || gRes.status === 503) {
          if (!discovered) {
            discovered = true;
            const liveModels = await discoverFlashModels(geminiKey);
            // Prefer lighter, less crowded models first when the main one is busy
            liveModels.sort((a, b) => Number(/lite/i.test(b)) - Number(/lite/i.test(a)));
            for (const lm of liveModels) {
              if (!tried.has(lm)) queue.push(lm);
            }
          }
          if (queue.length > 0) {
            await new Promise((r) => setTimeout(r, 600));
            continue;
          }
        }
        break;
      }

      const gJson = await gRes.json();
      const rawText = gJson?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) {
        return jsonRes({ error: "음식을 인식하지 못했어요. 조금 더 자세히 입력해 주세요." }, 422);
      }

      const parsed = extractJsonObject(rawText);
      if (!parsed) {
        console.error("Unparseable JSON from Gemini:", rawText);
        return jsonRes({ error: "분석 결과를 읽지 못했어요. 다시 시도해 주세요." }, 500);
      }

      const items = Array.isArray(parsed.items)
        ? parsed.items
            .filter((it: Record<string, unknown>) => it && String(it.name || "").trim())
            .slice(0, 15)
            .map((it: Record<string, unknown>) => ({
              meal: ["b", "l", "d", "s"].includes(String(it.meal)) ? String(it.meal) : defaultMeal,
              name: String(it.name).trim().slice(0, 40),
              label: String(it.label || "1인분").trim().slice(0, 30),
              kcal: Math.max(0, Math.round(Number(it.kcal) || 0)),
              p: Math.max(0, Math.round((Number(it.p) || 0) * 10) / 10),
              c: Math.max(0, Math.round((Number(it.c) || 0) * 10) / 10),
              f: Math.max(0, Math.round((Number(it.f) || 0) * 10) / 10),
            }))
        : [];

      rateMap.set(rKey, used + 1);

      return jsonRes({
        transcript: String(parsed.transcript || text || "").trim(),
        items,
      });
    } catch (err) {
      console.error(`parse-meal fetch error (${model}):`, err);
      lastStatus = 504;
      lastReason = err instanceof Error && err.name === "AbortError"
        ? "Gemini 응답 시간 초과"
        : (err instanceof Error ? err.message : String(err));
      break;
    }
  }

  if (lastStatus === 400 || lastStatus === 403) {
    return jsonRes({ error: `Gemini API 키 확인이 필요해요 (${lastStatus}: ${lastReason || "권한 오류"})` }, 502);
  }
  if (lastStatus === 429) {
    return jsonRes({ error: "Gemini 무료 호출 한도에 도달했어요. 1분 뒤 다시 시도해 주세요." }, 429);
  }
  if (lastStatus === 503) {
    return jsonRes({ error: "지금 AI 서버에 요청이 몰려 있어요. 잠시 후 다시 눌러 주세요." }, 503);
  }
  return jsonRes({ error: `AI 분석 오류 (${lastStatus}${lastReason ? `: ${lastReason}` : ""})` }, 502);
});
