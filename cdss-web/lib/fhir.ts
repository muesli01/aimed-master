export type AllergyUI = {
  substanceCode: string;
  substanceSystem: string;
  substanceDisplay: string;
  criticality: "low" | "high" | "unable-to-assess";
  clinicalStatus: "active" | "inactive" | "resolved";
  verificationStatus: "confirmed" | "unconfirmed" | "refuted" | "entered-in-error";
  manifestationCode: string;
  manifestationSystem: string;
  manifestationDisplay: string;
};

export function buildPatient(id: string, name: string) {
  return {
    resourceType: "Patient",
    id,
    name: [{ use: "official", text: name }]
  };
}

export function buildEncounter(id: string, patientId: string, startISO: string) {
  return {
    resourceType: "Encounter",
    id,
    status: "in-progress",
    subject: { reference: `Patient/${patientId}` },
    period: { start: startISO }
  };
}

export function buildObservationNote(id: string, patientId: string, text: string) {
  return {
    resourceType: "Observation",
    id,
    status: "final",
    category: [
      {
        coding: [
          {
            system: "http://terminology.hl7.org/CodeSystem/observation-category",
            code: "clinical",
            display: "Clinical"
          }
        ]
      }
    ],
    code: { coding: [{ system: "http://loinc.org", code: "11506-3", display: "Note" }], text: "Clinical note (summary)" },
    subject: { reference: `Patient/${patientId}` },
    effectiveDateTime: new Date().toISOString(),
    valueString: text
  };
}

export function buildAllergyIntolerance(id: string, patientId: string, a: any) {
  return {
    resourceType: "AllergyIntolerance",
    id,
    clinicalStatus: {
      coding: [{ system: "http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical", code: a.clinicalStatus }]
    },
    verificationStatus: {
      coding: [{ system: "http://terminology.hl7.org/CodeSystem/allergyintolerance-verification", code: a.verificationStatus }]
    },
    type: "allergy",
    category: ["food"],
    criticality: a.criticality,
    code: {
      coding: [{ system: a.substanceSystem, code: a.substanceCode, display: a.substanceDisplay }],
      text: a.substanceDisplay
    },
    patient: { reference: `Patient/${patientId}` },
    reaction: [
      {
        manifestation: [
          {
            coding: [
              {
                system: a.manifestationSystem,
                code: a.manifestationCode,
                display: a.manifestationDisplay
              }
            ],
            text: a.manifestationDisplay
          }
        ]
      }
    ]
  };
}

export function buildBundleForCDS(patient: any, encounter: any, resources: any[]) {
  const entries = [patient, encounter, ...resources].map((r) => ({ resource: r, fullUrl: `${r.resourceType}/${r.id}` }));
  return {
    resourceType: "Bundle",
    type: "collection",
    entry: entries
  };
}
