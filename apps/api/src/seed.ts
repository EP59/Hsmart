import { randomUUID } from 'node:crypto';
import { Database } from './modules/database';
import { hashPassword } from './modules/auth';

const sampleXRaySvg = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600"><rect width="600" height="600" fill="%230c1014"/><text x="30" y="50" fill="%238a9ba8" font-family="monospace" font-size="16">HOSPITAL GENERAL HSMART - DEPT. RADIOLOGÍA</text><text x="30" y="80" fill="%238a9ba8" font-family="monospace" font-size="14">ESTUDIO: TELERRADIOGRAFÍA DE TÓRAX PA</text><text x="30" y="105" fill="%238a9ba8" font-family="monospace" font-size="12">FECHA: 2026-10-25 · EXP: 000101 · POSICIÓN: BIPEDESTACIÓN</text><path d="M 300 130 L 300 520" stroke="%23394b59" stroke-width="22" stroke-linecap="round"/><ellipse cx="300" cy="340" rx="90" ry="110" fill="%231a2630" stroke="%23394b59" stroke-width="4"/><ellipse cx="280" cy="360" rx="65" ry="85" fill="%23243340" opacity="0.8"/><path d="M 230 180 Q 140 220 150 440 Q 220 480 270 440 Z" fill="%23131d24" stroke="%23486581" stroke-width="3"/><path d="M 370 180 Q 460 220 450 440 Q 380 480 330 440 Z" fill="%23131d24" stroke="%23486581" stroke-width="3"/><g stroke="%23334e68" stroke-width="6" fill="none" opacity="0.6"><path d="M 285 200 Q 200 210 180 240"/><path d="M 285 240 Q 180 250 165 290"/><path d="M 285 280 Q 170 300 160 340"/><path d="M 285 320 Q 170 350 165 390"/><path d="M 315 200 Q 400 210 420 240"/><path d="M 315 240 Q 420 250 435 290"/><path d="M 315 280 Q 430 300 440 340"/><path d="M 315 320 Q 430 350 435 390"/></g><circle cx="390" cy="380" r="30" fill="%2352697d" opacity="0.35"/><text x="320" y="340" fill="%239fb3c8" font-family="monospace" font-size="11">INFILTRADO BASAL DERECHO</text><line x1="390" y1="350" x2="390" y2="370" stroke="%239fb3c8" stroke-width="1.5"/><text x="470" y="550" fill="%23bcccdc" font-family="monospace" font-size="28" font-weight="bold">R</text></svg>`;

export async function seed(db: Database) {
  const passwordHash = await hashPassword('DemoHsmart2026!');
  await db.transaction(async (tx) => {
    // 1. Usuarios con todos los roles
    for (const [username, name, role] of [
      ['admin', 'Andrea · Coordinación', 'admin'],
      ['admision', 'Emilio · Admisión', 'admission'],
      ['enfermeria', 'Sofía · Enfermería', 'nursing'],
      ['limpieza', 'Luis · Limpieza', 'cleaning'],
      ['doctor', 'Dr. Ramírez · Médico', 'doctor'],
      ['laboratorio', 'Lab. Torres · Laboratorio', 'lab'],
      ['farmacia', 'Farm. Ríos · Farmacia', 'pharmacy'],
      ['direccion', 'Dra. Salas · Dirección', 'director'],
      ['facturacion', 'Marta · Facturación', 'billing'],
      ['imagenologia', 'Téc. Vera · Imagenología', 'imaging'],
      ['sistemas', 'Óscar · Sistemas', 'it'],
    ])
      await tx.query(
        'INSERT INTO users(id,username,name,role,password_hash) VALUES($1,$2,$3,$4,$5) ON CONFLICT(username) DO NOTHING',
        [randomUUID(), username, name, role, passwordHash],
      );

    const [admin] = await tx.query("SELECT id FROM users WHERE username='admin'");
    const [doctor] = await tx.query("SELECT id FROM users WHERE username='doctor'");
    const [nurse] = await tx.query("SELECT id FROM users WHERE username='enfermeria'");
    const [labTech] = await tx.query("SELECT id FROM users WHERE username='laboratorio'");

    const [{ count }] = await tx.query('SELECT COUNT(*)::int AS count FROM beds');
    if (count === 0) {
      const people = [
        ['Elena', 'Martínez Ruiz'],
        ['Ricardo', 'Santos Vega'],
        ['Lucía', 'Hernández Pérez'],
        ['Mateo', 'García López'],
        ['Isabel', 'Torres Díaz'],
        ['Jorge', 'Mendoza Cruz'],
      ];
      for (let i = 0; i < 12; i++) {
        const id = randomUUID();
        const area = i < 6 ? 'Medicina interna' : i < 9 ? 'Cirugía general' : 'Urgencias';
        const status =
          i < 5 || i === 9 ? 'occupied' : i === 7 || i === 10 ? 'cleaning' : 'available';
        await tx.query('INSERT INTO beds(id,code,area,floor,status) VALUES($1,$2,$3,$4,$5)', [
          id,
          `${i < 9 ? 'H' : 'U'}-${101 + i}`,
          area,
          i < 9 ? 1 : 0,
          status,
        ]);
        if (status === 'occupied') {
          const person = people[i === 9 ? 5 : i];
          const patientId = randomUUID(),
            admissionId = randomUUID();
          await tx.query(
            'INSERT INTO patients(id,given_name,family_name,birth_date) VALUES($1,$2,$3,$4)',
            [patientId, ...person, '1985-06-15'],
          );
          await tx.query(
            'INSERT INTO admissions(id,patient_id,type,service,critical,created_by) VALUES($1,$2,$3,$4,$5,$6)',
            [
              admissionId,
              patientId,
              i === 9 ? 'emergency' : 'hospitalization',
              area,
              i === 9,
              admin.id,
            ],
          );
          await tx.query('INSERT INTO assignments(id,bed_id,admission_id) VALUES($1,$2,$3)', [
            randomUUID(),
            id,
            admissionId,
          ]);
        } else if (status === 'cleaning') {
          await tx.query(
            'INSERT INTO cleaning_tasks(id,bed_id,started_at,started_by) VALUES($1,$2,$3,$4)',
            [
              randomUUID(),
              id,
              i === 7 ? new Date().toISOString() : null,
              i === 7 ? admin.id : null,
            ],
          );
        }
      }
    }

    // 2. Poblar historias clínicas y casos si aún no existen
    const [{ notesCount }] = await tx.query(
      'SELECT COUNT(*)::int AS "notesCount" FROM clinical_notes',
    );
    if (notesCount === 0) {
      const activeAdmissions = await tx.query(
        `SELECT a.id, a.patient_id AS "patientId", p.given_name AS "givenName", p.family_name AS "familyName", a.critical, a.service
         FROM admissions a JOIN patients p ON p.id=a.patient_id WHERE a.discharged_at IS NULL`,
      );

      for (const adm of activeAdmissions) {
        const docId = doctor?.id || admin.id;
        const nurseId = nurse?.id || admin.id;

        // Diagnósticos
        const isCritical = adm.critical;
        const diagDesc = isCritical
          ? 'Traumatismo craneoencefálico moderado con síndrome vertiginoso'
          : adm.service === 'Medicina interna'
            ? 'Neumonía adquirida en la comunidad, lóbulo inferior derecho'
            : 'Colecistitis aguda litiásica en fase de resolución';
        const diagCode = isCritical
          ? 'S06.0'
          : adm.service === 'Medicina interna'
            ? 'J18.9'
            : 'K80.0';

        await tx.query(
          `INSERT INTO diagnoses(id,admission_id,recorded_by,code,description,type,is_primary)
           VALUES($1,$2,$3,$4,$5,'confirmed',true)`,
          [randomUUID(), adm.id, docId, diagCode, diagDesc],
        );

        // Signos vitales
        await tx.query(
          `INSERT INTO vital_signs(id,admission_id,recorded_by,temperature,heart_rate,systolic_bp,diastolic_bp,respiratory_rate,oxygen_saturation,weight,height,notes)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [
            randomUUID(),
            adm.id,
            nurseId,
            isCritical ? 37.8 : 36.6,
            isCritical ? 98 : 74,
            isCritical ? 135 : 120,
            isCritical ? 88 : 80,
            isCritical ? 22 : 18,
            isCritical ? 94.5 : 98.0,
            72.5,
            168.0,
            isCritical
              ? 'Paciente con cefalea leve, orientado en 3 esferas.'
              : 'Signos vitales dentro de parámetros normales.',
          ],
        );

        // Notas clínicas
        const noteId = randomUUID();
        await tx.query(
          `INSERT INTO clinical_notes(id,admission_id,author_id,type,content)
           VALUES($1,$2,$3,'anamnesis',$4)`,
          [
            noteId,
            adm.id,
            docId,
            `PACIENTE: ${adm.givenName} ${adm.familyName}
MOTIVO DE INGRESO: ${isCritical ? 'Cuadro de traumatismo craneoencefálico con pérdida momentánea de conciencia.' : 'Tos productiva de 4 días de evolución, alzas térmicas no cuantificadas y dolor pleurítico.'}

ANTECEDENTES:
- Alergias: Niega alergias medicamentosas conocidas.
- Quirúrgicos: Sin antecedentes de importancia.
- Crónico-degenerativos: Niega diabetes ni hipertensión.

EXPLORACIÓN FÍSICA:
Paciente consciente, normocéfalo, pupilas isocóricas fotorreactivas. Tórax simétrico con murmullo vesicular presente, disminución de ruidos respiratorios en base derecha. Abdomen blando, depresible, no doloroso a la palpación. Extremidades íntegras sin edema.

PLAN:
1. Reposo relativo en cama asignada.
2. Monitorización horaria de signos vitales.
3. Cobertura antibiótica y analgesia reglada.
4. Tele de tórax y laboratorios de control.`,
          ],
        );

        await tx.query(
          `INSERT INTO clinical_notes(id,admission_id,author_id,type,content)
           VALUES($1,$2,$3,'evolution',$4)`,
          [
            randomUUID(),
            adm.id,
            docId,
            `NOTA DE EVOLUCIÓN:
Paciente refiere mejoría clínica respecto al ingreso. Disminución de la disnea y la cefalea. Tolerando adecuadamente la vía oral. Se mantienen indicaciones previas y se espera reporte de laboratorio matutino.`,
          ],
        );

        // Triage
        await tx.query(
          `INSERT INTO triage_records(id,patient_id,admission_id,assessed_by,level,chief_complaint,discriminator,temperature,heart_rate,systolic_bp,oxygen_saturation,consciousness,notes)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'alert',$12)`,
          [
            randomUUID(),
            adm.patientId,
            adm.id,
            nurseId,
            isCritical ? 2 : 3,
            isCritical
              ? 'Traumatismo craneoencefálico con cefalea intensa'
              : 'Fiebre persistente y dificultad respiratoria leve',
            isCritical ? 'Dolor severo' : 'Alza térmica persistente',
            isCritical ? 37.8 : 36.8,
            isCritical ? 98 : 76,
            isCritical ? 135 : 120,
            isCritical ? 94.5 : 98.0,
            'Se clasifica según escala de Manchester y se ingresa a camilla para valoración médica inmediata.',
          ],
        );

        // Imagen radiográfica adjunta en el primer paciente
        if (adm.service === 'Medicina interna') {
          await tx.query(
            `INSERT INTO media_attachments(id,entity_type,entity_id,uploaded_by,filename,mime_type,size_bytes,data_url,description)
             VALUES($1,'clinical_note',$2,$3,$4,$5,$6,$7,$8)`,
            [
              randomUUID(),
              noteId,
              docId,
              'Radiografia_Torax_PA.svg',
              'image/svg+xml',
              sampleXRaySvg.length,
              sampleXRaySvg,
              'Telerradiografía de tórax PA de control - Infiltrado basal derecho',
            ],
          );
        }

        // Orden de laboratorio
        const labOrderId = randomUUID();
        await tx.query(
          `INSERT INTO lab_orders(id,admission_id,ordered_by,priority,status,notes)
           VALUES($1,$2,$3,$4,'completed',$5)`,
          [
            labOrderId,
            adm.id,
            docId,
            isCritical ? 'urgent' : 'routine',
            'Perfil hematológico y metabólico basal de control',
          ],
        );

        await tx.query(
          `INSERT INTO lab_order_items(id,order_id,test_name,test_code,sample_type,result_value,result_unit,reference_range,is_abnormal,resulted_at)
           VALUES
           ($1,$2,'Hemoglobina','HB','Sangre total','14.2','g/dL','12.0 - 16.0',false,NOW()),
           ($3,$2,'Leucocitos totales','WBC','Sangre total','12,400','/mm³','4,500 - 11,000',true,NOW()),
           ($4,$2,'Plaquetas','PLT','Sangre total','245,000','/mm³','150,000 - 450,000',false,NOW()),
           ($5,$2,'Glucosa en ayuno','GLU','Suero','94','mg/dL','70 - 100',false,NOW()),
           ($6,$2,'Creatinina sérica','CREAT','Suero','0.9','mg/dL','0.6 - 1.2',false,NOW())`,
          [randomUUID(), labOrderId, randomUUID(), randomUUID(), randomUUID(), randomUUID()],
        );

        // Prescripción de farmacia
        const rxId = randomUUID();
        await tx.query(
          `INSERT INTO prescriptions(id,admission_id,prescribed_by,status,notes)
           VALUES($1,$2,$3,'active','Tratamiento de sostén y cobertura antimicrobiana')`,
          [rxId, adm.id, docId],
        );

        await tx.query(
          `INSERT INTO prescription_items(id,prescription_id,drug_name,concentration,dose,route,frequency,duration_days,instructions)
           VALUES
           ($1,$2,'Ceftriaxona','1 g','1 g','Intravenosa','Cada 12 horas',7,'Diluir en 100 ml de solución salina, pasar en 30 min'),
           ($3,$2,'Paracetamol','500 mg','1 g','Oral','Cada 8 horas',3,'Tomar en caso de dolor o temperatura superior a 38°C'),
           ($4,$2,'Omeprazol','40 mg','40 mg','Intravenosa','Cada 24 horas',5,'Administrar por la mañana en ayuno')`,
          [randomUUID(), rxId, randomUUID(), randomUUID()],
        );
      }
    }

    // 3. Estudios de radiología, también para bases creadas antes de este módulo
    const [{ radiologyCount }] = await tx.query(
      'SELECT COUNT(*)::int AS "radiologyCount" FROM radiology_orders',
    );
    if (radiologyCount === 0) {
      const activeAdmissions = await tx.query(
        `SELECT a.id, a.critical, a.service FROM admissions a
         WHERE a.discharged_at IS NULL ORDER BY a.admitted_at`,
      );
      const docId = doctor?.id || admin.id;
      const reporterId = labTech?.id || docId;
      for (const adm of activeAdmissions) {
        const id = randomUUID();
        if (adm.critical) {
          await tx.query(
            `INSERT INTO radiology_orders(id,admission_id,ordered_by,modality,study,body_region,priority,clinical_indication,contrast)
             VALUES($1,$2,$3,'ct','Tomografía simple de cráneo','Cráneo','stat',$4,false)`,
            [
              id,
              adm.id,
              docId,
              'TCE moderado con pérdida transitoria de la conciencia. Descartar hemorragia.',
            ],
          );
        } else if (adm.service === 'Medicina interna') {
          await tx.query(
            `INSERT INTO radiology_orders(id,admission_id,ordered_by,modality,study,body_region,priority,
             clinical_indication,contrast,status,findings,impression,reported_by,reported_at)
             VALUES($1,$2,$3,'xray','Telerradiografía de tórax PA','Tórax','routine',$4,false,'completed',$5,$6,$7,NOW())`,
            [
              id,
              adm.id,
              docId,
              'Tos productiva, fiebre y dolor pleurítico. Sospecha de neumonía.',
              'Opacidad alveolar en lóbulo inferior derecho con broncograma aéreo. Senos costofrénicos libres. Silueta cardiaca de tamaño normal. Sin neumotórax.',
              'Consolidación basal derecha compatible con neumonía adquirida en la comunidad.',
              reporterId,
            ],
          );
          await tx.query(
            `INSERT INTO media_attachments(id,entity_type,entity_id,uploaded_by,filename,mime_type,size_bytes,data_url,description)
             VALUES($1,'radiology_study',$2,$3,'Torax_PA.svg','image/svg+xml',$4,$5,'Proyección PA')`,
            [randomUUID(), id, reporterId, sampleXRaySvg.length, sampleXRaySvg],
          );
        } else {
          await tx.query(
            `INSERT INTO radiology_orders(id,admission_id,ordered_by,modality,study,body_region,priority,clinical_indication,contrast)
             VALUES($1,$2,$3,'ultrasound','Ultrasonido de hígado y vías biliares','Abdomen superior','urgent',$4,false)`,
            [id, adm.id, docId, 'Control de colecistitis aguda litiásica.'],
          );
        }
      }
    }

    // 4. Inventario, alergias y agenda, también para bases creadas antes de estos módulos
    const [{ medCount }] = await tx.query('SELECT COUNT(*)::int AS "medCount" FROM medications');
    if (medCount === 0) {
      for (const [name, presentation, stock, min, price] of [
        ['Ceftriaxona', 'Frasco ámpula 1 g', 80, 20, 95],
        ['Paracetamol', 'Tableta 500 mg', 500, 100, 2.5],
        ['Omeprazol', 'Frasco ámpula 40 mg', 12, 20, 60],
        ['Amoxicilina', 'Cápsula 500 mg', 240, 60, 4],
        ['Ibuprofeno', 'Tableta 400 mg', 300, 80, 3],
        ['Metformina', 'Tableta 850 mg', 200, 60, 2],
      ] as const)
        await tx.query(
          "INSERT INTO medications(id,name,presentation,stock,min_stock,unit_price,expires_on) VALUES($1,$2,$3,$4,$5,$6,CURRENT_DATE+INTERVAL '1 year')",
          [randomUUID(), name, presentation, stock, min, price],
        );
      const patientId = randomUUID();
      await tx.query(
        `INSERT INTO patients(id,given_name,family_name,birth_date,sex,blood_type,phone,emergency_contact,insurer,policy_number)
         VALUES($1,'Carmen','Ortega Luna','1972-03-09','female','O+','462 000 0000','Raúl Ortega (hermano)','Seguros Ejemplo','SE-2044')`,
        [patientId],
      );
      for (const [kind, description, detail, severe] of [
        ['allergy', 'Penicilina', 'Anafilaxia', true],
        ['condition', 'Diabetes tipo 2', 'Desde 2015', false],
        ['medication', 'Metformina', '850 mg cada 12 horas', false],
      ] as const)
        await tx.query(
          'INSERT INTO health_items(id,patient_id,kind,description,detail,severe,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [randomUUID(), patientId, kind, description, detail, severe, admin.id],
        );
      await tx.query(
        `INSERT INTO appointments(id,patient_id,doctor_id,kind,specialty,room,starts_at,reason,created_by)
         VALUES($1,$2,$3,'consult','Medicina interna','Consultorio 1',date_trunc('hour',NOW())+INTERVAL '1 hour','Control de diabetes',$4)`,
        [randomUUID(), patientId, doctor?.id || admin.id, admin.id],
      );
    }
  });
}
