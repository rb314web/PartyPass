import { tr, trMessage } from '../../../i18n/tr';
import { getDateFnsLocale } from '../../../utils/locale';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { Bell, CalendarDays, Check, CheckCheck, ChevronDown, ChevronRight, CircleAlert, Inbox } from 'lucide-react';
import type { useNotifications } from '../../../hooks/useNotifications';

interface Props {
  notices: ReturnType<typeof useNotifications>;
  limit: number;
  more: () => void;
}

export default function ActivitiesNotificationsPanel({notices,limit,more}:Props) {
  const {notifications,markAsRead,markAllAsRead,loading,loadFailed,actionFailed,retry}=notices;
  const [unread,setUnread]=useState(false);
  const [saving,setSaving]=useState(false);
  const current=notifications.slice(0,limit);
  const rows=unread ? current.filter(row=>!row.read) : current;
  const markAll=async()=>{
    setSaving(true);
    try {await markAllAsRead();} finally {setSaving(false);}
  };
  return <section className="activities__feed activities__notices" aria-label={tr('Powiadomienia')}>
    <div className="activities__tabs">
      <button type="button" aria-pressed={!unread} onClick={()=>setUnread(false)}>{tr('Wszystkie')}</button>
      <button type="button" aria-pressed={unread} onClick={()=>setUnread(true)}>{tr('Nieprzeczytane')}</button>
      <button type="button" className="activities__mark" onClick={markAll} disabled={saving||!current.some(n=>!n.read)}>
        <CheckCheck size={18}/>{tr('Oznacz wszystkie jako przeczytane')}
      </button>
    </div>
    {loadFailed&&<div role="alert" className="activities__error">{tr('Nie udało się pobrać powiadomień.')}<button type="button" onClick={retry}>{tr('Spróbuj ponownie')}</button></div>}
    {actionFailed&&<div role="alert" className="activities__error">{tr('Nie udało się zapisać zmiany. Spróbuj ponownie.')}</div>}
    {rows.map(item=>{
      const Icon=item.type==='reminder'?CalendarDays:item.type==='warning'?CircleAlert:Bell;
      const body=<><span className="activities__portrait"><Icon size={18}/></span>
        <span className="activities__copy">
          <strong>{trMessage(item.title)}</strong><span>{trMessage(item.message)}</span>
          <time dateTime={item.timestamp.toISOString()}>{format(item.timestamp,'d MMMM yyyy · HH:mm',{locale: getDateFnsLocale()})}</time>
        </span></>;
      return <article key={item.id} className={'activities__notice '+(item.type==='warning'?'tone-amber':'tone-violet')} data-unread={!item.read}>
        {item.actionUrl?.startsWith('/dashboard/') ?
          <Link to={item.actionUrl} onClick={()=>{if(!item.read) void markAsRead(item.id);}}>{body}<ChevronRight size={17}/></Link>
          :<div>{body}</div>}
        {!item.read&&<button type="button" aria-label={tr('Oznacz jako przeczytane — {{title}}', { title: trMessage(item.title) })}
          title={tr('Oznacz jako przeczytane')} onClick={()=>void markAsRead(item.id)}><Check size={19}/></button>}
      </article>
    })}
    {loading&&<p role="status">{tr('Ładowanie powiadomień…')}</p>}
    {!loading&&!loadFailed&&!rows.length&&<div className="activities__empty"><Inbox/><h2>{unread?tr('Brak nieprzeczytanych powiadomień'):tr('Brak powiadomień')}</h2></div>}
    {notifications.length>limit&&<button type="button" className="activities__more" disabled={loading} onClick={more}>{tr('Pokaż starsze')}<ChevronDown size={16}/></button>}
  </section>;
}
