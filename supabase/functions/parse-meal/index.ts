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
const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") || "gemini-2.5-flash";

// Per-isolate daily rate limit counter (memberId:YYYY-MM-DD -> count)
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonRes({ error: "POST 요청만 지원합니다." }, 405);
  }

  const geminiKey = Deno.env.get("GEMINI_API_KEY");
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

  // Verify Marry Me session token via service role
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
사용자가 말하거나 입력한 내용을 분석해서 먹은 음식 목록과 영양성분(칼로리, 단백질, 탄수화물, 지방)을 JSON으로 반환하세요.

규칙:
1. meal 값은 반드시 "b"(아침), "l"(점심), "d"(저녁), "s"(간식) 중 하나여야 합니다. 사용자가 끼니를 명시하지 않았으면 "${defaultMeal}"을 사용하세요.
2. 아래 "사용자 저장 음식"에 해당하는 음식이면 그 영양성분을 우선 기준으로 삼아 수량에 맞게 비례 계산하세요.
3. 저장 목록에 없는 일반 한국 음식/프랜차이즈/음료는 일반적인 한국 1인분 기준 영양성분을 현실적으로 추정하세요.
4. "반 그릇", "반 개", "조금", "2팩", "1.5개" 같은 분량 표현을 label(예: "반 그릇", "1팩 × 2")과 영양성분에 정확히 반영하세요.
5. 음성이 입력된 경우 transcript에 한국어로 들은 내용을 자연스럽게 적고, 텍스트만 입력된 경우 입력 텍스트를 그대로 넣으세요.
6. 음식과 관련 없는 내용이면 items를 빈 배열로 반환하세요.

사용자 저장 음식:
${foodsContext}`;

  const parts: Array<Record<string, unknown>> = [];
  if (audioBase64) {
    parts.push({
      inline_data: {
        mime_type: mimeType,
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

  const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(geminiKey)}`;

  const geminiBody = {
    system_instruction: { parts: [{ text: systemPrompt }] },
    contents: [{ role: "user", parts }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          transcript: { type: "STRING" },
          items: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                meal: { type: "STRING", enum: ["b", "l", "d", "s"] },
                name: { type: "STRING" },
                label: { type: "STRING" },
                kcal: { type: "NUMBER" },
                p: { type: "NUMBER" },
                c: { type: "NUMBER" },
                f: { type: "NUMBER" },
              },
              required: ["meal", "name", "label", "kcal", "p", "c", "f"],
            },
          },
        },
        required: ["transcript", "items"],
      },
    },
  };

  try {
    const gRes = await fetch(geminiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(geminiBody),
    });

    if (!gRes.ok) {
      const errText = await gRes.text();
      console.error("Gemini error:", gRes.status, errText);
      return jsonRes({ error: "AI 분석 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요." }, 502);
    }

    const gJson = await gRes.json();
    const rawText = gJson?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      return jsonRes({ error: "음식을 인식하지 못했어요. 조금 더 자세히 말해 주세요." }, 422);
    }

    const parsed = JSON.parse(rawText);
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
    console.error("parse-meal unexpected error:", err);
    return jsonRes({ error: "분석 결과를 처리하지 못했어요." }, 500);
  }
});
