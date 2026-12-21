import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABEL, istDate, OFFER_AUDIENCE_LABEL, OFFER_AUDIENCES } from '@hostels/shared';
import { SubmitButton } from '@/components/SubmitButton';
import { Badge, Card, Empty, Field, Flash, Input, PageHeader, Select, Table, Td, Textarea } from '@/components/ui';
import { api, requireAdmin } from '@/lib/api';
import { dateLabel } from '@/lib/format';
import { addBrandAction, addOfferAction, setBrandActiveAction, setOfferActiveAction } from './actions';

type Props = { searchParams: Promise<{ error?: string; ok?: string }> };

/** Partner brands and their offers (PRP-18). Add a brand only once its deal is signed. */
export default async function AdminOffers({ searchParams }: Props) {
  await requireAdmin('/admin/offers');
  const q = await searchParams;
  const client = await api();
  const [brands, offers] = await Promise.all([client.admin.brands(), client.admin.offers()]);
  const today = istDate();
  return (
    <>
      <PageHeader title="Offers" subtitle="Brands we've signed with, and the coupons people can claim. Claims are counted for each brand's report." />
      <Flash error={q.error} ok={q.ok} />

      <h2 className="mb-3 text-lg font-semibold">Brands</h2>
      {brands.length === 0 ? (
        <Empty title="No brands yet">Add a brand once its deal is signed.</Empty>
      ) : (
        <Table head={['Brand', 'Link', 'State', '']}>
          {brands.map((b) => (
            <tr key={b.id}>
              <Td className="font-medium">{b.name}</Td>
              <Td className="[overflow-wrap:anywhere]">{b.link}</Td>
              <Td>{b.active ? <Badge tone="green">On</Badge> : <Badge>Off</Badge>}</Td>
              <Td>
                <form action={setBrandActiveAction}>
                  <input type="hidden" name="brandId" value={b.id} />
                  <input type="hidden" name="active" value={String(!b.active)} />
                  <SubmitButton size="sm" variant="ghost" aria-label={`${b.active ? 'Switch off' : 'Switch on'} ${b.name}`}>
                    {b.active ? 'Switch off' : 'Switch on'}
                  </SubmitButton>
                </form>
              </Td>
            </tr>
          ))}
        </Table>
      )}

      <Card className="mt-4">
        <h3 className="font-semibold">Add a brand</h3>
        <form action={addBrandAction} className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Brand name">
            <Input name="name" required maxLength={60} />
          </Field>
          <Field label="Website or app link">
            <Input name="link" type="url" required maxLength={300} placeholder="https://" />
          </Field>
          <Field label="Short description" optional>
            <Input name="description" maxLength={200} />
          </Field>
          <Field label="Logo" optional>
            <Input name="logo" type="file" accept="image/jpeg,image/png,image/webp" />
          </Field>
          <div className="sm:col-span-2">
            <SubmitButton>Add brand</SubmitButton>
          </div>
        </form>
      </Card>

      <h2 className="mb-3 mt-8 text-lg font-semibold">Offers</h2>
      {offers.length === 0 ? (
        <Empty title="No offers yet" />
      ) : (
        <Table head={['Offer', 'Dates', 'For', 'Claims', 'State', '']}>
          {offers.map((o) => (
            <tr key={o.id}>
              <Td>
                <div className="font-medium">{o.title}</div>
                <div className="text-xs text-ink-muted">{o.brand.name}{o.code ? ` · ${o.code}` : ''}</div>
              </Td>
              <Td>{dateLabel(o.startsOn)} – {dateLabel(o.endsOn)}</Td>
              <Td>
                {OFFER_AUDIENCE_LABEL[o.audience]}
                {o.spendCategory && <div className="text-xs text-ink-muted">Matches {EXPENSE_CATEGORY_LABEL[o.spendCategory].toLowerCase()} spending</div>}
              </Td>
              <Td>{o.totalLimit ? `${o.claims} of ${o.totalLimit}` : o.claims}</Td>
              <Td>{o.active ? <Badge tone="green">On</Badge> : <Badge>Off</Badge>}</Td>
              <Td>
                <form action={setOfferActiveAction}>
                  <input type="hidden" name="offerId" value={o.id} />
                  <input type="hidden" name="active" value={String(!o.active)} />
                  <SubmitButton size="sm" variant="ghost" aria-label={`${o.active ? 'Switch off' : 'Switch on'} ${o.title}`}>
                    {o.active ? 'Switch off' : 'Switch on'}
                  </SubmitButton>
                </form>
              </Td>
            </tr>
          ))}
        </Table>
      )}

      {brands.length > 0 && (
        <Card className="mt-4">
          <h3 className="font-semibold">Add an offer</h3>
          <form action={addOfferAction} className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Brand">
              <Select name="brandId">
                {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </Field>
            <Field label="Title">
              <Input name="title" required maxLength={80} />
            </Field>
            <Field label="Coupon code" hint="A code, a link, or both.">
              <Input name="code" maxLength={40} />
            </Field>
            <Field label="Offer link" optional>
              <Input name="link" type="url" maxLength={300} placeholder="https://" />
            </Field>
            <Field label="Starts">
              <Input name="startsOn" type="date" required defaultValue={today} />
            </Field>
            <Field label="Ends">
              <Input name="endsOn" type="date" required />
            </Field>
            <Field label="Who sees it">
              <Select name="audience" defaultValue="everyone">
                {OFFER_AUDIENCES.map((a) => <option key={a} value={a}>{OFFER_AUDIENCE_LABEL[a]}</option>)}
              </Select>
            </Field>
            <Field label="Total coupons" optional hint="Leave empty for no limit.">
              <Input name="totalLimit" type="number" min={1} step={1} />
            </Field>
            <Field label="Matches spending on" optional hint="Shown to shared homes that spend on this.">
              <Select name="spendCategory" defaultValue="">
                <option value="">No spending match</option>
                {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{EXPENSE_CATEGORY_LABEL[c]}</option>)}
              </Select>
            </Field>
            <Field label="Details" optional>
              <Textarea name="details" rows={2} maxLength={300} />
            </Field>
            <Field label="Terms" optional>
              <Textarea name="terms" rows={2} maxLength={500} />
            </Field>
            <div className="sm:col-span-2">
              <SubmitButton>Add offer</SubmitButton>
            </div>
          </form>
        </Card>
      )}
    </>
  );
}
