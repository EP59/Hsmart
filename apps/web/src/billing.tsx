import { useState } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import type { Account, AccountSummary } from '@hsmart/contracts';
import { newKey, post, put } from './api';
import { Empty, ErrorNotice } from './components';
import {
  FormModal,
  Loading,
  SearchBox,
  Tabs,
  dateTime,
  money,
  record,
  useAction,
  useDebounced,
  useLoad,
} from './ui';

type Price = { code: string; name: string; price: number };
const METHODS: Record<string, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  insurer: 'Aseguradora',
};
const CLAIMS = {
  pending: 'En revisión',
  authorized: 'Autorizada',
  rejected: 'Rechazada',
  paid: 'Pagada',
};

export function Billing() {
  const [tab, setTab] = useState<'accounts' | 'prices'>('accounts');
  const [patientId, setPatientId] = useState<string | null>(null);
  if (patientId) return <AccountView id={patientId} onBack={() => setPatientId(null)} />;
  return (
    <section className="panel">
      <Tabs
        label="Facturación"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'accounts', label: 'Cuentas' },
          { id: 'prices', label: 'Precios' },
        ]}
      />
      {tab === 'accounts' ? <Accounts onOpen={setPatientId} /> : <Prices />}
    </section>
  );
}
function Accounts({ onOpen }: { onOpen: (id: string) => void }) {
  const [search, setSearch] = useState('');
  const { data, error, refresh } = useLoad<AccountSummary[]>(
    `/billing/accounts?search=${encodeURIComponent(useDebounced(search))}`,
  );
  return (
    <>
      <SearchBox
        value={search}
        onChange={setSearch}
        label="Buscar paciente por nombre o expediente"
      />
      {!data ? (
        <Loading error={error} retry={refresh} />
      ) : !data.length ? (
        <Empty title="Sin cuentas">
          Los cargos se crean solos al atender. También puedes buscar a un paciente para abrir su
          cuenta.
        </Empty>
      ) : (
        <div className="row-list">
          {data.map((a) => (
            <div className="data-row" key={a.patientId}>
              <div className="row-main">
                <strong>{a.patientName}</strong>
                <span>
                  Exp. {record(a.recordNumber)} · {a.insurer || 'Particular'}
                </span>
              </div>
              <span className={`status-pill ${a.balance > 0 ? 'cleaning' : 'available'}`}>
                {a.balance > 0 ? `Debe ${money(a.balance)}` : 'Sin adeudo'}
              </span>
              <button className="button secondary" onClick={() => onOpen(a.patientId)}>
                Abrir cuenta
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
function Prices() {
  const { data, error, refresh } = useLoad<Price[]>('/billing/prices');
  const [editing, setEditing] = useState<Price | null>(null);
  if (!data) return <Loading error={error} retry={refresh} />;
  return (
    <div className="row-list">
      <p className="muted-text">
        Un cambio de precio aplica solo a cargos nuevos. El precio de medicamentos está en el
        inventario.
      </p>
      {data.map((p) => (
        <div className="data-row" key={p.code}>
          <div className="row-main">
            <strong>{p.name}</strong>
          </div>
          <strong>{money(p.price)}</strong>
          <button className="button secondary" onClick={() => setEditing(p)}>
            Cambiar
          </button>
        </div>
      ))}
      {editing && (
        <FormModal
          title={editing.name}
          submit="Guardar precio"
          initial={editing}
          fields={[
            {
              name: 'price',
              label: 'Precio',
              type: 'number',
              min: 0,
              step: '0.01',
              required: true,
            },
          ]}
          onClose={() => setEditing(null)}
          onSubmit={async (v) => {
            await put(`/billing/prices/${editing.code}`, v);
            setEditing(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}
function AccountView({ id, onBack }: { id: string; onBack: () => void }) {
  const base = `/billing/accounts/${id}`;
  const { data, error, refresh } = useLoad<Account>(base);
  const prices = useLoad<Price[]>('/billing/prices');
  const [dialog, setDialog] = useState<'charge' | 'pay' | 'claim' | { authorize: string } | null>(
    null,
  );
  const action = useAction(refresh);
  if (!data) return <Loading error={error} retry={refresh} />;
  const close = () => setDialog(null);
  const save = async (work: Promise<unknown>) => {
    await work;
    close();
    refresh();
  };
  const claim = (claimId: string, body: object) => put(`/billing/claims/${claimId}`, body);
  const p = data.patient;
  const inProcess = data.claims
    .filter((c) => c.status === 'pending' || c.status === 'authorized')
    .reduce((s, c) => s + c.amount, 0);
  const claimable = Math.max(0, Math.round((data.balance - inProcess) * 100) / 100);
  return (
    <section className="panel print-area">
      <button className="text-button no-print" onClick={onBack}>
        <ArrowLeft size={18} /> Todas las cuentas
      </button>
      <div className="section-title">
        <div>
          <h2>
            {p.givenName} {p.familyName}
          </h2>
          <p>
            Estado de cuenta · Exp. {record(p.recordNumber)} ·{' '}
            {p.insurer ? `${p.insurer}, póliza ${p.policyNumber || 'sin registrar'}` : 'Particular'}
          </p>
        </div>
        <button className="button secondary no-print" onClick={() => window.print()}>
          <Printer size={18} /> Imprimir
        </button>
      </div>
      <div className="tile-row">
        <div className="tile">
          <span>Total de cargos</span>
          <strong>{money(data.total)}</strong>
        </div>
        <div className="tile">
          <span>Pagado</span>
          <strong>{money(data.paid)}</strong>
        </div>
        <div className="tile">
          <span>Saldo pendiente</span>
          <strong>{money(data.balance)}</strong>
        </div>
      </div>
      <div className="row-actions no-print">
        <button
          className="button primary"
          disabled={data.balance <= 0}
          onClick={() => setDialog('pay')}
        >
          Registrar pago
        </button>
        <button className="button secondary" onClick={() => setDialog('charge')}>
          Agregar cargo
        </button>
        {p.insurer && (
          <button
            className="button secondary"
            disabled={claimable <= 0}
            onClick={() => setDialog('claim')}
          >
            Solicitar a aseguradora
          </button>
        )}
      </div>
      {action.error && <ErrorNotice message={action.error} />}
      <h3 className="block-title">Cargos</h3>
      <div className="row-list">
        {!data.charges.length && <p className="muted-text">Sin cargos.</p>}
        {data.charges.map((c) => (
          <div className={`data-row ${c.voided ? 'inactive' : ''}`} key={c.id}>
            <div className="row-main">
              <strong>{c.concept}</strong>
              <span>
                {dateTime(c.createdAt)} · {c.code} · {c.quantity} × {money(c.unitPrice)}
              </span>
            </div>
            <strong>{c.voided ? 'Cancelado' : money(c.total)}</strong>
            {!c.voided && (
              <button
                className="button secondary no-print"
                disabled={action.busy}
                onClick={() =>
                  confirm(`¿Cancelar el cargo "${c.concept}"?`) &&
                  void action.run(() => post(`/billing/charges/${c.id}/void`, {}, newKey()))
                }
              >
                Cancelar
              </button>
            )}
          </div>
        ))}
      </div>
      {data.claims.length > 0 && <h3 className="block-title">Aseguradora</h3>}
      <div className="row-list">
        {data.claims.map((c) => (
          <div className="data-row" key={c.id}>
            <div className="row-main">
              <strong>
                {c.insurer} · {money(c.amount)}
              </strong>
              <span>
                Póliza {c.policyNumber}
                {c.authorizationCode ? ` · Autorización ${c.authorizationCode}` : ''}
              </span>
            </div>
            <span className="status-pill occupied">{CLAIMS[c.status]}</span>
            <div className="row-actions no-print">
              {c.status === 'pending' && (
                <button className="button primary" onClick={() => setDialog({ authorize: c.id })}>
                  Autorizada
                </button>
              )}
              {c.status === 'authorized' && (
                <button
                  className="button primary"
                  disabled={action.busy}
                  onClick={() =>
                    confirm(`¿Confirmas que la aseguradora pagó ${money(c.amount)}?`) &&
                    void action.run(() => claim(c.id, { status: 'paid' }))
                  }
                >
                  Ya pagó
                </button>
              )}
              {(c.status === 'pending' || c.status === 'authorized') && (
                <button
                  className="button secondary"
                  disabled={action.busy}
                  onClick={() =>
                    confirm('¿Marcar la solicitud como rechazada?') &&
                    void action.run(() => claim(c.id, { status: 'rejected' }))
                  }
                >
                  Rechazada
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <h3 className="block-title">Pagos</h3>
      <div className="row-list">
        {!data.payments.length && <p className="muted-text">Sin pagos.</p>}
        {data.payments.map((x) => (
          <div className="data-row" key={x.id}>
            <div className="row-main">
              <strong>{METHODS[x.method]}</strong>
              <span>{dateTime(x.createdAt)}</span>
            </div>
            <strong>{money(x.amount)}</strong>
          </div>
        ))}
      </div>
      {dialog === 'pay' && (
        <FormModal
          title="Registrar pago"
          submit="Registrar pago"
          onClose={close}
          initial={{ amount: data.balance }}
          fields={[
            {
              name: 'amount',
              label: 'Monto',
              type: 'number',
              min: 0.01,
              max: data.balance,
              step: '0.01',
              required: true,
            },
            {
              name: 'method',
              label: 'Forma de pago',
              type: 'select',
              options: ['cash', 'card', 'transfer'].map((value) => ({
                value,
                label: METHODS[value],
              })),
            },
          ]}
          onSubmit={(v) => save(post(`${base}/payments`, v, newKey()))}
        />
      )}
      {dialog === 'charge' && prices.data && (
        <FormModal
          title="Agregar cargo"
          submit="Agregar cargo"
          onClose={close}
          initial={{ quantity: 1 }}
          fields={[
            {
              name: 'code',
              label: 'Servicio',
              type: 'select',
              options: prices.data.map((x) => ({
                value: x.code,
                label: `${x.name} · ${money(x.price)}`,
              })),
            },
            { name: 'quantity', label: 'Cantidad', type: 'number', min: 1, required: true },
          ]}
          onSubmit={(v) => save(post(`${base}/charges`, v, newKey()))}
        />
      )}
      {dialog === 'claim' && (
        <FormModal
          title="Solicitar autorización"
          description={`${p.insurer} · póliza ${p.policyNumber || 'sin registrar'}`}
          submit="Crear solicitud"
          onClose={close}
          initial={{ amount: claimable }}
          fields={[
            {
              name: 'amount',
              label: 'Monto',
              type: 'number',
              min: 0.01,
              max: claimable,
              step: '0.01',
              required: true,
            },
          ]}
          onSubmit={(v) => save(post(`${base}/claims`, v, newKey()))}
        />
      )}
      {dialog && typeof dialog === 'object' && (
        <FormModal
          title="Autorización de la aseguradora"
          submit="Guardar"
          onClose={close}
          fields={[{ name: 'authorizationCode', label: 'Número de autorización', required: true }]}
          onSubmit={(v) => save(claim(dialog.authorize, { ...v, status: 'authorized' }))}
        />
      )}
    </section>
  );
}
