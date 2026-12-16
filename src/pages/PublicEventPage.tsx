import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { BuyerAccount } from '../event-commerce/BuyerAccount';
import type { BuyerIdentity } from '../event-commerce/BuyerAccount';
import { EventCheckout, EventOrders } from '../event-commerce/EventCommerce';
import { commerceClient, EVENTS_API } from '../event-commerce/client';
import { eventHeroCover, heroImages, publicEventPayload } from '../event-commerce/publicEvent';
import type { PublicEventPayload } from '../event-commerce/publicEvent';
import { videoEmbedUrl } from '../event-commerce/eventPage';
import { EventHeroCarousel } from '../event-commerce/EventHeroCarousel';
import { actionTextColor, money } from '../event-commerce/types';
import { EventCaravanInvitationGate, EventCaravanOrganizer } from '../event-commerce/EventCaravans';
import { eventCalendarDate, eventTextPalette } from '../event-commerce/presentation';
import type { CommerceRequest, EventOffers } from '../event-commerce/types';
import './public-event.css';

export function PublicEventPage({ churchSlug, eventSlug, initialData }: { churchSlug: string; eventSlug: string; initialData?: PublicEventPayload }) {
  const [data, setData] = useState<PublicEventPayload | null>(initialData || null), [loading, setLoading] = useState(!initialData), [error, setError] = useState('');
  const [buyer, setBuyer] = useState<BuyerIdentity | null>(null), [tab, setTab] = useState<'checkout' | 'orders' | 'organize'>('checkout');
  const [invitationToken, setInvitationToken] = useState(''), [queryReady, setQueryReady] = useState(false);
  const [preselectedLot, setPreselectedLot] = useState('');
  const [recovery, setRecovery] = useState<{ organization_id: string; event_id: string; organization_name: string } | null>(null), [recoveryError, setRecoveryError] = useState('');
  const request = useMemo(() => commerceClient(data?.organization_id || recovery?.organization_id || ''), [data?.organization_id, recovery?.organization_id]);
  useEffect(() => { setInvitationToken(new URLSearchParams(window.location.search).get('caravana') || ''); setQueryReady(true); }, []);
  useEffect(() => {
    if (initialData) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    void fetch(`${EVENTS_API}/public/events/${encodeURIComponent(churchSlug)}/${encodeURIComponent(eventSlug)}`, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error(response.status === 404 ? 'Esta página não está disponível no momento.' : 'Não foi possível carregar o evento. Tente novamente.');
      const result = await response.json(); setData(publicEventPayload(result.data ?? result));
    }).catch(error => { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Não foi possível carregar o evento.'); else setError('Não foi possível carregar o evento. Atualize a página para tentar novamente.'); }).finally(() => { clearTimeout(timeout); setLoading(false); });
    return () => { controller.abort(); clearTimeout(timeout); };
  }, [churchSlug, eventSlug, initialData]);
  useEffect(() => {
    setRecovery(null); setRecoveryError('');
    if (data || loading || !buyer) return;
    let active = true;
    void commerceClient('')<{ organization_id: string; event_id: string; organization_name: string }>(`/public/events/${encodeURIComponent(churchSlug)}/${encodeURIComponent(eventSlug)}/purchase-context`).then(context => { if (active) setRecovery(context); }).catch(() => { if (active) setRecoveryError('Não encontramos compras acessíveis para esta conta neste evento. Confira a conta usada na compra ou procure a organização.'); });
    return () => { active = false; };
  }, [buyer, churchSlug, eventSlug, data, loading]);
  useEffect(() => {
    if (!data) return;
    document.title = `${data.event.title} · ${data.organization_name}`;
    const metadata: Record<string, string> = { 'og:title': data.event.title, 'og:description': data.event.description.slice(0, 240), 'og:image': eventHeroCover(data), 'og:url': data.public_url || window.location.href.split('?')[0], 'og:site_name': data.organization_name };
    for (const [property, content] of Object.entries(metadata)) {
      let tag = document.querySelector<HTMLMetaElement>(`meta[property="${property}"]`);
      if (!tag) { tag = document.createElement('meta'); tag.setAttribute('property', property); document.head.append(tag); }
      tag.content = content;
    }
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (description) description.content = data.event.description.slice(0, 240);
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical) canonical.href = data.public_url || window.location.href.split('?')[0];
    document.querySelectorAll('script[type="application/ld+json"]').forEach(node => node.remove());
  }, [data]);
  if (loading) return <main className="event-public event-empty"><p role="status">Preparando os detalhes do encontro…</p></main>;
  if (!data) return <main className="event-public"><section className="event-section"><h1>Página indisponível</h1><p>{error || 'O evento não está publicado.'}</p><h2>Já realizou uma compra?</h2><p>Entre com a conta utilizada na compra para acessar seus pedidos e ingressos.</p><BuyerAccount buyer={buyer} onChange={setBuyer} />{recoveryError && <p role="alert">{recoveryError}</p>}{recovery && buyer && <EventOrders key={`${recovery.organization_id}:${recovery.event_id}:${buyer.id}`} request={request} eventId={recovery.event_id} />}</section></main>;
  const { event, document: page } = data;
  const palette = eventTextPalette(page.theme.background_color, page.theme.primary_color);
  const styles = { '--ec-primary': page.theme.primary_color, '--ec-on-primary': actionTextColor(page.theme.primary_color), '--ec-ink-accent': eventTextPalette('#edf4f5', page.theme.primary_color).accent, '--ep-primary': page.theme.primary_color, '--ep-on-primary': actionTextColor(page.theme.primary_color), '--ep-background': page.theme.background_color, '--ep-text': palette.text, '--ep-muted': palette.muted, '--ep-accent-text': palette.accent, '--ep-border': palette.border } as CSSProperties;
  const renderTickets = () => <section className="event-section event-purchase" id="ingressos" aria-label="Inscrições e compras">
    <div className="event-section-heading"><span>SEU PRÓXIMO ENCONTRO</span><h2>{page.blocks.find(block => block.type === 'tickets')?.content.title || 'Garanta sua participação'}</h2></div>
    <div className="event-purchase-tabs" role="group" aria-label="Opções de inscrição"><button type="button" aria-pressed={tab === 'checkout'} onClick={() => setTab('checkout')}>Inscrever-se</button><button type="button" aria-pressed={tab === 'orders'} onClick={() => setTab('orders')}>Minhas compras</button>{data.features.caravan_individual_signup && <button type="button" aria-pressed={tab === 'organize'} onClick={() => setTab('organize')}>Organizar caravana</button>}</div>
    {!buyer && tab === 'checkout' && data.features.checkout && !invitationToken && <PublicOfferPreview eventId={data.event_id} request={request} selected={preselectedLot} onSelect={setPreselectedLot} />}
    <BuyerAccount buyer={buyer} onChange={setBuyer} />
    {tab === 'checkout' && queryReady && data.features.checkout && <EventCaravanInvitationGate organizationId={data.organization_id} eventId={data.event_id} request={request} initialToken={invitationToken} onTokenChange={setInvitationToken} allowManual={data.features.caravan_individual_signup} buyerId={buyer?.id}>{invitation => buyer ? <EventCheckout key={`${data.event_id}:${buyer.id}:${invitation?.token || ''}`} organizationId={data.organization_id} eventId={data.event_id} request={request} canCaravan={data.features.caravans} buyerId={buyer.id} buyerName={buyer.name} buyerEmail={buyer.email} initialLotId={preselectedLot} invitation={invitation} /> : invitation ? <PublicOfferPreview eventId={data.event_id} request={request} selected={preselectedLot} onSelect={setPreselectedLot} /> : null}</EventCaravanInvitationGate>}
    {buyer && tab === 'orders' && <EventOrders key={`${data.organization_id}:${data.event_id}:${buyer.id}`} request={request} eventId={data.event_id} canIndividualCaravan={data.features.caravan_individual_signup} />}
    {buyer && tab === 'organize' && <EventCaravanOrganizer key={`${data.organization_id}:${data.event_id}:${buyer.id}`} organizationId={data.organization_id} eventId={data.event_id} request={request} enabled={data.features.caravan_individual_signup === true} />}
    {tab === 'checkout' && !data.features.checkout && <p>As inscrições não estão abertas neste momento. Acesse “Minhas compras” para consultar pedidos já realizados.</p>}
  </section>;
  return <div className="event-public" style={styles}>
    <a className="event-skip" href="#event-content">Ir para o conteúdo</a>
    <header className="event-brand"><a href="#event-content" aria-label={`Página do evento de ${data.organization_name}`}>{data.organization_name}</a><a href="#ingressos" onClick={() => setTab('orders')}>Minhas compras</a></header>
    <main id="event-content">{page.blocks.filter(block => block.visible).map(block => {
      const content = block.content;
      if (block.type === 'hero') return <EventHeroCarousel key={block.id} images={heroImages(content, event.image_url)} enabled={data.features.hero_carousel === true} label={`Imagens de capa de ${event.title}`}>
        <div className="event-hero-copy"><span>{data.organization_name}</span><h1>{event.title}</h1>{content.title && content.title !== event.title && <p className="event-hero-subtitle">{content.title}</p>}{content.text && <p>{content.text}</p>}<div className="event-hero-facts"><span>{eventCalendarDate(event.start_date)}</span><span>{event.location}</span></div><a className="event-button" href="#ingressos" onClick={() => setTab('checkout')}>{content.cta_label || 'Quero participar'}</a></div>
      </EventHeroCarousel>;
      if (block.type === 'tickets') return <div key={block.id}>{renderTickets()}</div>;
      if (block.type === 'footer') return <footer className="event-footer" key={block.id}><strong>{data.organization_name}</strong><p>{content.text}</p><a href="#ingressos" onClick={() => setTab('orders')}>Acessar minhas compras</a><small>Experiência de inscrições Faith Hubs</small></footer>;
      if (block.type === 'video') {
        const video = videoEmbedUrl(content.video_url || event.video_url || '');
        return video ? <section className="event-section" key={block.id}><h2>{content.title}</h2>{content.text && <p>{content.text}</p>}<iframe className="event-video" src={video} title={content.title || 'Vídeo do evento'} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allow="fullscreen; picture-in-picture" allowFullScreen sandbox="allow-scripts allow-same-origin allow-presentation" /></section> : null;
      }
      if (block.type === 'gallery') return <section className="event-section" key={block.id}><h2>{content.title}</h2>{content.text && <p>{content.text}</p>}<div className="event-gallery">{content.items?.map((item, index) => item.image_url && <figure key={index}><img src={item.image_url} alt={item.alt || ''} loading="lazy" />{(item.title || item.text) && <figcaption><strong>{item.title}</strong>{item.text && <p>{item.text}</p>}</figcaption>}</figure>)}</div></section>;
      if (block.type === 'faq') return <section className="event-section" key={block.id}><h2>{content.title}</h2>{content.items?.map((item, index) => <details className="event-faq" key={index}><summary>{item.title}</summary><p>{item.text}</p></details>)}</section>;
      if (block.type === 'agenda') return <section className="event-section" key={block.id}><h2>{content.title}</h2>{content.text && <p>{content.text}</p>}<ol className="event-agenda">{content.items?.map((item, index) => <li key={index}><time>{item.time}</time><div><h3>{item.title}</h3><p>{item.text}</p></div></li>)}</ol></section>;
      if (block.type === 'location') return <section className="event-section event-location" key={block.id}><h2>{content.title || 'Como chegar'}</h2><p><strong>{event.location}</strong></p>{content.text && <p>{content.text}</p>}{event.location && <a className="event-link" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location)}`} target="_blank" rel="noreferrer">Abrir localização ↗</a>}</section>;
      return <section className="event-section event-about" key={block.id}><h2>{content.title}</h2><p>{content.text || event.description}</p>{content.image_url && <img src={content.image_url} alt="" loading="lazy" />}</section>;
    })}
    {!page.blocks.some(block => block.type === 'tickets' && block.visible) && <section className="event-section" id="ingressos"><h2>Minhas compras</h2><BuyerAccount buyer={buyer} onChange={setBuyer} />{buyer && <EventOrders key={`${data.organization_id}:${data.event_id}:${buyer.id}`} request={request} eventId={data.event_id} />}</section>}
    </main>
  </div>;
}

function PublicOfferPreview({ eventId, request, selected, onSelect }: { eventId: string; request: CommerceRequest; selected: string; onSelect: (id: string) => void }) {
  const [offers, setOffers] = useState<EventOffers | null>(null), [error, setError] = useState('');
  useEffect(() => { let active = true; void request<EventOffers>(`/events/${encodeURIComponent(eventId)}/offers`).then(value => { if (active) setOffers(value); }).catch(() => { if (active) setError('Consulte a disponibilidade após entrar na sua conta.'); }); return () => { active = false; }; }, [eventId, request]);
  if (error) return <p>{error}</p>;
  if (!offers) return <p role="status">Consultando ingressos…</p>;
  return <div className="ec-checkout ec-card"><label>Escolha seu ingresso<select value={selected || offers.offers[0]?.lot_id || ''} onChange={event => onSelect(event.target.value)}>{offers.offers.map(offer => <option key={offer.lot_id} value={offer.lot_id}>{offer.category_name ? `${offer.category_name} · ` : ''}{offer.name} — {offer.price_cents === 0 ? 'Gratuito' : money(offer.price_cents)}</option>)}</select></label><p>Entre ou crie sua conta para informar os participantes e confirmar a disponibilidade. {offers.caravan_enabled && 'Você também pode comprar para uma caravana.'}</p></div>;
}
