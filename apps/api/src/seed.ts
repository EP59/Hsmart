import { randomUUID } from 'node:crypto';
import { Database } from './modules/database';
import { hashPassword } from './modules/auth';

export async function seed(db: Database) {
  const passwordHash = await hashPassword('DemoHsmart2026!');
  await db.transaction(async (tx) => {
    // Different function instances can initialize together on a cold deployment.
    if (db.isPostgres) await tx.query('SELECT pg_advisory_xact_lock(482020)');
    for (const [username, name, role] of [
      ['admin', 'Andrea · Coordinación', 'admin'],
      ['admision', 'Emilio · Admisión', 'admission'],
      ['enfermeria', 'Sofía · Enfermería', 'nursing'],
      ['limpieza', 'Luis · Limpieza', 'cleaning'],
    ])
      await tx.query(
        'INSERT INTO users(id,username,name,role,password_hash) VALUES($1,$2,$3,$4,$5) ON CONFLICT(username) DO NOTHING',
        [randomUUID(), username, name, role, passwordHash],
      );
    const [{ count }] = await tx.query('SELECT COUNT(*)::int AS count FROM beds');
    if (count > 0) return;
    const [admin] = await tx.query("SELECT id FROM users WHERE username='admin'");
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
      const status = i < 5 || i === 9 ? 'occupied' : i === 7 || i === 10 ? 'cleaning' : 'available';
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
          [randomUUID(), id, i === 7 ? new Date().toISOString() : null, i === 7 ? admin.id : null],
        );
      }
    }
  });
}
