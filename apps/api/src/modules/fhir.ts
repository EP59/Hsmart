// Read-only HL7 FHIR R4 export of a patient record.
export function toFhir(r: any) {
  const subject = { reference: `urn:uuid:${r.patient.id}` };
  const entries: { fullUrl: string; resource: any }[] = [];
  const add = (resourceType: string, id: string, data: object) =>
    entries.push({ fullUrl: `urn:uuid:${id}`, resource: { resourceType, id, ...data } });
  const iso = (d: any) => (d ? new Date(d).toISOString() : undefined);
  const encounter = (id: string) => ({ reference: `urn:uuid:${id}` });
  const coded = (system: string, code: string) => [{ coding: [{ system, code }] }];
  const p = r.patient;
  add('Patient', p.id, {
    identifier: [
      { system: 'urn:hsmart:expediente', value: String(p.recordNumber).padStart(6, '0') },
    ],
    name: [{ ...(p.familyName ? { family: p.familyName } : {}), given: [p.givenName] }],
    gender: p.sex || 'unknown',
    ...(p.birthDate ? { birthDate: p.birthDate } : {}),
    ...(p.phone ? { telecom: [{ system: 'phone', value: p.phone }] } : {}),
  });
  for (const a of r.admissions)
    add('Encounter', a.id, {
      status: a.dischargedAt ? 'finished' : 'in-progress',
      class: {
        system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode',
        code: a.type === 'emergency' ? 'EMER' : a.type === 'outpatient' ? 'AMB' : 'IMP',
      },
      subject,
      serviceType: { text: a.service },
      period: { start: iso(a.admittedAt), ...(a.dischargedAt ? { end: iso(a.dischargedAt) } : {}) },
    });
  for (const h of r.health) {
    if (h.kind === 'allergy')
      add('AllergyIntolerance', h.id, {
        clinicalStatus: coded(
          'http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical',
          h.active ? 'active' : 'inactive',
        )[0],
        criticality: h.severe ? 'high' : 'low',
        code: { text: h.description },
        patient: subject,
        ...(h.detail ? { reaction: [{ manifestation: [{ text: h.detail }] }] } : {}),
      });
    else if (h.kind === 'medication')
      add('MedicationStatement', h.id, {
        status: h.active ? 'active' : 'stopped',
        medicationCodeableConcept: { text: h.description },
        subject,
        ...(h.detail ? { dosage: [{ text: h.detail }] } : {}),
      });
    else if (h.kind === 'condition')
      add('Condition', h.id, {
        clinicalStatus: coded(
          'http://terminology.hl7.org/CodeSystem/condition-clinical',
          h.active ? 'active' : 'inactive',
        )[0],
        code: { text: h.description },
        subject,
      });
    else if (h.kind === 'surgery')
      add('Procedure', h.id, { status: 'completed', code: { text: h.description }, subject });
    else
      add('FamilyMemberHistory', h.id, {
        status: 'completed',
        patient: subject,
        relationship: { text: h.detail || 'No especificado' },
        condition: [{ code: { text: h.description } }],
      });
  }
  for (const d of r.diagnoses)
    add('Condition', d.id, {
      category: coded(
        'http://terminology.hl7.org/CodeSystem/condition-category',
        'encounter-diagnosis',
      ),
      verificationStatus: coded(
        'http://terminology.hl7.org/CodeSystem/condition-ver-status',
        d.type === 'differential'
          ? 'differential'
          : d.type === 'working'
            ? 'provisional'
            : 'confirmed',
      )[0],
      code: {
        text: d.description,
        ...(d.code ? { coding: [{ system: 'http://hl7.org/fhir/sid/icd-10', code: d.code }] } : {}),
      },
      subject,
      encounter: encounter(d.admissionId),
      recordedDate: iso(d.recordedAt),
    });
  const vitals = [
    ['temperature', '8310-5', 'Temperatura corporal', 'Cel'],
    ['heartRate', '8867-4', 'Frecuencia cardiaca', '/min'],
    ['respiratoryRate', '9279-1', 'Frecuencia respiratoria', '/min'],
    ['oxygenSaturation', '59408-5', 'Saturación de oxígeno', '%'],
    ['systolicBp', '8480-6', 'Presión sistólica', 'mm[Hg]'],
    ['diastolicBp', '8462-4', 'Presión diastólica', 'mm[Hg]'],
    ['weight', '29463-7', 'Peso', 'kg'],
    ['height', '8302-2', 'Talla', 'cm'],
  ];
  for (const v of r.vitals)
    add('Observation', v.id, {
      status: 'final',
      category: coded('http://terminology.hl7.org/CodeSystem/observation-category', 'vital-signs'),
      code: { coding: [{ system: 'http://loinc.org', code: '85353-1' }], text: 'Signos vitales' },
      subject,
      encounter: encounter(v.admissionId),
      effectiveDateTime: iso(v.recordedAt),
      component: vitals
        .filter(([key]) => v[key] !== null)
        .map(([key, code, text, unit]) => ({
          code: { coding: [{ system: 'http://loinc.org', code }], text },
          valueQuantity: { value: v[key], system: 'http://unitsofmeasure.org', code: unit },
        })),
    });
  for (const o of r.lab)
    for (const i of o.items)
      if (i.resultedAt)
        add('Observation', i.id, {
          status: 'final',
          category: coded(
            'http://terminology.hl7.org/CodeSystem/observation-category',
            'laboratory',
          ),
          code: { text: i.testName },
          subject,
          encounter: encounter(o.admissionId),
          effectiveDateTime: iso(i.resultedAt),
          valueString: [i.resultValue, i.resultUnit].filter(Boolean).join(' '),
          ...(i.referenceRange ? { referenceRange: [{ text: i.referenceRange }] } : {}),
          ...(i.isAbnormal
            ? {
                interpretation: coded(
                  'http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation',
                  'A',
                ),
              }
            : {}),
        });
  for (const s of r.radiology)
    if (s.status === 'completed')
      add('DiagnosticReport', s.id, {
        status: 'final',
        code: { text: s.study },
        subject,
        encounter: encounter(s.admissionId),
        issued: iso(s.reportedAt),
        conclusion: s.impression,
      });
  for (const rx of r.prescriptions)
    for (const i of rx.items)
      add('MedicationRequest', i.id, {
        status: {
          active: 'active',
          dispensed: 'active',
          cancelled: 'cancelled',
          suspended: 'on-hold',
        }[rx.status as string],
        intent: 'order',
        medicationCodeableConcept: {
          text: [i.drugName, i.concentration].filter(Boolean).join(' '),
        },
        subject,
        encounter: encounter(rx.admissionId),
        authoredOn: iso(rx.prescribedAt),
        dosageInstruction: [{ text: `${i.dose}, ${i.route}, ${i.frequency}` }],
      });
  return {
    resourceType: 'Bundle',
    type: 'collection',
    timestamp: new Date().toISOString(),
    entry: entries,
  };
}
