/**
 * Provider-neutral tool/function-call definitions for the two-call
 * note-generation architecture (PRD §6.3.3). JSON Schemas mirror the Zod
 * schemas in ../schemas/soap.ts, written in Anthropic `tool_use` dialect;
 * callers translate to their provider's schema dialect at call time (e.g.
 * `toGeminiSchema` in apps/worker/src/lib/gemini.ts).
 *
 * Typed loosely as `unknown`-friendly objects so this package does not need a
 * hard dependency on any single LLM provider's SDK.
 */

export interface LLMToolDef {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

const nullableString = { type: ["string", "null"] } as const;

export const SOAP_TOOL: LLMToolDef = {
  name: "generate_soap_note",
  description:
    "Generate a structured SOAP clinical note from the provided transcript. " +
    "All fields must be grounded in the transcript. Return null for any field " +
    "not mentioned. Do not infer, expand, or guess.",
  input_schema: {
    type: "object",
    properties: {
      chief_complaint: nullableString,
      patient_info: {
        type: "object",
        description:
          "Demographic details the patient/doctor stated aloud, if any — distinct " +
          "from clinical content. Low-yield by design: only fill a field if it was " +
          "actually said (e.g. 'I'm his wife calling in for him' implying gender), " +
          "never guess. This only ever backfills a currently-empty field on the " +
          "patient record — it can never overwrite what's already on file.",
        properties: {
          gender: { type: ["string", "null"], enum: ["male", "female", "other", null] },
          phone: nullableString,
        },
        required: ["gender", "phone"],
        additionalProperties: false,
      },
      subjective: {
        type: "object",
        properties: {
          history_of_present_illness: nullableString,
          past_medical_history: nullableString,
          medications_reported_by_patient: nullableString,
          allergies: nullableString,
          review_of_systems: nullableString,
        },
        required: [
          "history_of_present_illness",
          "past_medical_history",
          "medications_reported_by_patient",
          "allergies",
          "review_of_systems",
        ],
        additionalProperties: false,
      },
      objective: {
        type: "object",
        properties: {
          vital_signs: {
            ...nullableString,
            description:
              "Any vital readings stated (blood pressure, heart rate, temperature, " +
              "SpO2, weight), verbatim. A later step extracts structured values from " +
              "this text alone, so a reading left out here is lost entirely.",
          },
          physical_examination: nullableString,
          investigations_ordered: nullableString,
          investigations_reported: nullableString,
        },
        required: [
          "vital_signs",
          "physical_examination",
          "investigations_ordered",
          "investigations_reported",
        ],
        additionalProperties: false,
      },
      assessment: {
        type: "object",
        properties: {
          primary_diagnosis: nullableString,
          differential_diagnoses: {
            type: ["array", "null"],
            items: { type: "string" },
          },
          clinical_impression: nullableString,
        },
        required: ["primary_diagnosis", "differential_diagnoses", "clinical_impression"],
        additionalProperties: false,
      },
      plan: {
        type: "object",
        properties: {
          treatment_plan: nullableString,
          prescriptions_raw: {
            ...nullableString,
            description:
              "Every medication mentioned in the consultation — newly prescribed, " +
              "continued, refilled, dose-adjusted, or recommended as an OTC/generic " +
              "category — even without a specific brand name. A later step extracts " +
              "structured prescriptions from this text alone.",
          },
          referrals: nullableString,
          patient_education: nullableString,
          follow_up: nullableString,
        },
        required: [
          "treatment_plan",
          "prescriptions_raw",
          "referrals",
          "patient_education",
          "follow_up",
        ],
        additionalProperties: false,
      },
      note_language: { type: "string", enum: ["en", "hi-roman", "mixed"] },
      transcript_duration_seconds: { type: "number" },
    },
    required: [
      "chief_complaint",
      "patient_info",
      "subjective",
      "objective",
      "assessment",
      "plan",
      "note_language",
      "transcript_duration_seconds",
    ],
    additionalProperties: false,
  },
};

export const PRESCRIPTION_TOOL: LLMToolDef = {
  name: "extract_prescriptions",
  description:
    "Extract every medication mentioned in the provided plan text, including " +
    "continued/refilled medications and generic categories (e.g. 'antibiotics', " +
    "'a painkiller') when no specific brand was named — extract the term as " +
    "given rather than skipping it. Drug names and dosage units must appear " +
    "verbatim in the input text. Do not expand abbreviations or convert units. " +
    "Return an empty array only if no medication of any kind is mentioned.",
  input_schema: {
    type: "object",
    properties: {
      prescriptions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            drug_name: {
              type: "string",
              description:
                "The medication as named in the text — a specific drug, or a generic " +
                "category/OTC term (e.g. 'antibiotics', 'painkillers') if that's all " +
                "that was said. Do not substitute a more specific name than was stated.",
            },
            dosage: nullableString,
            frequency: nullableString,
            route: nullableString,
            duration: nullableString,
            instructions: nullableString,
            quantity: nullableString,
          },
          required: [
            "drug_name",
            "dosage",
            "frequency",
            "route",
            "duration",
            "instructions",
            "quantity",
          ],
          additionalProperties: false,
        },
      },
      extraction_notes: nullableString,
    },
    required: ["prescriptions"],
    additionalProperties: false,
  },
};

export const VITALS_TOOL: LLMToolDef = {
  name: "extract_vitals",
  description:
    "Extract structured vital signs from the provided text. Numbers must appear " +
    "verbatim (or be an unambiguous unit conversion already present, e.g. reading " +
    "'BP 120/80' as blood_pressure '120/80') — do not invent a value, and do not " +
    "guess a 'normal' reading for a vital that wasn't mentioned. Return null for " +
    "any vital not present in the text.",
  input_schema: {
    type: "object",
    properties: {
      blood_pressure: {
        type: ["string", "null"],
        description: "Systolic/diastolic as stated, e.g. '120/80'.",
      },
      heart_rate_bpm: { type: ["number", "null"] },
      body_temp_f: { type: ["number", "null"], description: "Fahrenheit — convert from Celsius only if the source explicitly states Celsius." },
      spo2_percent: { type: ["number", "null"] },
      weight_kg: { type: ["number", "null"], description: "Kilograms — convert from lbs only if the source explicitly states lbs." },
    },
    required: ["blood_pressure", "heart_rate_bpm", "body_temp_f", "spo2_percent", "weight_kg"],
    additionalProperties: false,
  },
};

export const VISIT_SUMMARY_TOOL: LLMToolDef = {
  name: "generate_visit_summary",
  description:
    "Generate a plain-language visit summary for the patient from the finalised " +
    "clinical note. Avoid medical jargon. Only use information present in the note.",
  input_schema: {
    type: "object",
    properties: {
      chief_complaint_plain: { type: "string" },
      diagnosis_plain: { type: "string" },
      medications: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            how_to_take: nullableString,
          },
          required: ["name", "how_to_take"],
          additionalProperties: false,
        },
      },
      lifestyle_advice: nullableString,
      follow_up: nullableString,
    },
    required: [
      "chief_complaint_plain",
      "diagnosis_plain",
      "medications",
      "lifestyle_advice",
      "follow_up",
    ],
    additionalProperties: false,
  },
};
