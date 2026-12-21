import { Feedback } from '../../common/Toast/Toast';
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { format, startOfMonth, addMonths, isSameMonth } from 'date-fns';
import { pl } from 'date-fns/locale';
import {
  Activity as Pulse, Bell, ArrowLeft, Search, X, CalendarDays, ChevronDown, SlidersHorizontal, CalendarSearch,
  RotateCw, Inbox, ChevronRight
} from 'lucide-react';
import { queryKeys } from '../../../config/queryClient';
import { EventService } from '../../../services/firebase/eventService';
import { useAuth } from '../../../hooks/useAuth';
import { useNotifications } from '../../../hooks/useNotifications';
import { Activity } from '../../../types';
import PageHeader from '../../common/PageHeader/PageHeader';
import { DelayedSkeleton } from '../DashboardViewSkeleton/DashboardViewSkeleton';
import ActivitiesNotificationsPanel from './ActivitiesNotificationsPanel';
import ActivityTimeline from './ActivityTimeline';
import { ActivitySummary } from './ActivitySummary';
import { categories, Category, categoryOf, describeActivity, labels, normalize, Selection, summarize } from './activityModel';
import './Activities.scss';

const PAGE_SIZE = 25;

function useMonthlyFeed(userId: string, month: Date) {
  const [data,setData] = useState<{month:Date;rows:Activity[];cached:boolean}>();
  const [failed,setFailed] = useState(false);
  const [attempt,setAttempt] = useState(0);
  useEffect(()=>{
    setFailed(false);
    return EventService.subscribeToActivities(
      userId, month, addMonths(month,1),
      (rows,cached)=>setData({month,rows,cached}),
      ()=>setFailed(true)
    );
  },[userId,month,attempt]);
  const current = data?.month === month ? data : null;
  return {current,failed,retry:()=>setAttempt(n=>n+1)};
}

export default function Activities() {
  const {user}=useAuth();
  return user?.id ? <ActivityCenter key={user.id} userId={user.id}/> : null;
}

function ActivityCenter({userId}:{userId:string}) {
  const [month,setMonth]=useState(()=>startOfMonth(new Date()));
  const [day,setDay]=useState<number|null>(null);
  const [query,setQuery]=useState('');
  const [eventId,setEventId]=useState('');
  const [selection,setSelection]=useState<Selection>('all');
  const [visible,setVisible]=useState(PAGE_SIZE);
  const [showSummary,setShowSummary]=useState(false);
  const [inbox,setInbox]=useState(false);
  const [noticeLimit,setNoticeLimit]=useState(20);
  const notices=useNotifications(noticeLimit+1);
  const {current,failed,retry}=useMonthlyFeed(userId,month);
  const loading=!current&&!failed;
  const {data:events}=useQuery({
    queryKey:queryKeys.dashboardEvents(userId),
    queryFn:()=>EventService.getDashboardEvents(userId),
    enabled:!!current?.rows.some(row=>row.eventId && !row.eventTitle && !row.metadata?.eventTitle && !row.metadata?.newEventTitle),
  });

  const entries = useMemo(()=>{
    const titles=new Map(events?.map(event=>[event.id,event.title]));
    return (current?.rows ?? []).map(row=>describeActivity(row,titles));
  },[events,current]);
  const eventOptions = useMemo(()=>{
    const titles=new Map<string,string>();
    for(const entry of entries){
      if(entry.eventId && entry.title && !titles.has(entry.eventId)) titles.set(entry.eventId,entry.title);
    }
    return [...titles].sort((a,b)=>a[1].localeCompare(b[1],'pl'));
  },[entries]);
  const stats=useMemo(()=>{
    const terms=normalize(query).split(/\s+/);
    const filtered=entries.filter(row=>(!eventId || eventId===row.eventId) && terms.every(term=>row.text.includes(term)));
    return summarize(filtered,selection,day);
  },[entries,eventId,query,selection,day]);

  const reset=()=>{
    setQuery(''); setSelection('all'); setEventId(''); setDay(null); setVisible(PAGE_SIZE);
  };
  const changeMonth=(value:Date)=>{
    setMonth(startOfMonth(value));
    setDay(null);setEventId('');setVisible(PAGE_SIZE);
  };
  const selectType=(value:Selection)=>{
    setSelection(value);setVisible(PAGE_SIZE);
  };
  const selectDay=(number:number|null)=>{
    setDay(number);setVisible(PAGE_SIZE);
  };
  const exact=!(selection in categories);
  const hasFilters=day!==null || selection!=='all' || !!eventId || !!query.trim();
  const unread=notices.notifications.slice(0,noticeLimit).filter(n=>!n.read).length;
  const todayMonth=isSameMonth(month,new Date());
  const monthLabel=format(month,'LLLL yyyy',{locale:pl});
  const cached=current?.cached;
  return (
    <div className="activities dashboard-view dashboard-view--ready">
      <PageHeader title={inbox?'Powiadomienia':'Aktywności'} icon={inbox?Bell:Pulse}
        subtitle={inbox?'Wiadomości, przypomnienia i alerty':
          <span className="activities__status" data-live={!!current&&!cached&&!failed}>
            {failed?'Błąd połączenia':loading?'Pobieranie historii…':cached?'Dane z pamięci urządzenia':'Aktualizowane na bieżąco'}
          </span>}
        actions={<button type="button" className="activities__inbox-button" onClick={()=>setInbox(!inbox)}>
          {inbox?<><ArrowLeft size={17}/>Wróć do aktywności</>:<><Bell size={18}/><span>Powiadomienia</span>{unread>0&&<b>{unread}</b>}</>}
        </button>}
      />
      {inbox ? <ActivitiesNotificationsPanel notices={notices} limit={noticeLimit} more={()=>setNoticeLimit(n=>n+20)}/> :
      <div className="activities__layout">
        <aside className="activities__rail" data-expanded={showSummary}>
          <button type="button" className="activities__toggle" aria-expanded={showSummary} onClick={()=>setShowSummary(!showSummary)}>
            <CalendarDays size={18}/><strong>{monthLabel}</strong>
            <span>{showSummary?'Zwiń':'Kalendarz i RSVP'}</span><ChevronDown size={16}/>
          </button>
          <ActivitySummary month={month} changeMonth={changeMonth} day={day} selectDay={selectDay} selection={selection} selectType={selectType} stats={stats} loading={loading || (failed && !current)}/>
        </aside>
        <section className="activities__feed" aria-label="Historia aktywności">
          <div className="activities__controls">
            <label className="activities__field activities__search">
              <Search size={17} aria-hidden/>
              <input aria-label="Szukaj aktywności" placeholder="Szukaj osoby lub wydarzenia" value={query} onChange={event=>{setQuery(event.target.value); setVisible(PAGE_SIZE);}}/>
              {query && <button type="button" aria-label="Wyczyść wyszukiwanie" onClick={()=>setQuery('')}><X size={15}/></button>}
            </label>
            <label className="activities__field">
              <CalendarDays size={16} aria-hidden/>
              <select aria-label="Wydarzenie" value={eventId} onChange={e=>{setEventId(e.target.value);setVisible(PAGE_SIZE);}}>
                <option value="">Wszystkie wydarzenia</option>
                {eventOptions.map(([id,title])=><option key={id} value={id}>{title}</option>)}
                {eventId&&!eventOptions.some(([id])=>id===eventId)&&<option value={eventId}>Wybrane wydarzenie</option>}
              </select><ChevronDown size={15} aria-hidden/>
            </label>
            <label className={'activities__field activities__type'+(exact?' is-active':'')}>
              <SlidersHorizontal size={16} aria-hidden/>
              <select aria-label="Rodzaj aktywności" value={exact?selection:'all'} onChange={e=>selectType(e.target.value as Selection)}>
                <option value="all">Rodzaj</option>
                {Object.entries(labels).map(([type,label])=><option key={type} value={type}>{label}</option>)}
              </select><ChevronDown size={15} aria-hidden/>
            </label>
          </div>
          <div className="activities__tabs" role="group" aria-label="Kategorie aktywności">
            {(Object.keys(categories) as Category[]).map(key=>
              <button type="button" key={key} aria-pressed={categoryOf(selection)===key} onClick={()=>selectType(key)}>
                {categories[key]} <span>{stats.categoryCounts[key]}</span>
              </button>)}
          </div>
          {(hasFilters||!todayMonth)&&<div className="activities__applied">
            {day!==null&&<button type="button" aria-label="Usuń filtr dnia" onClick={()=>selectDay(null)}>
              {format(new Date(month.getFullYear(),month.getMonth(),day),'d MMMM',{locale:pl})}<X size={14}/></button>}
            {exact&&<button type="button" aria-label="Usuń filtr rodzaju" onClick={()=>selectType('all')}>{labels[selection as Activity['type']]}<X size={14}/></button>}
            <span role="status">Wyniki · {stats.matching.length}</span>
            {hasFilters&&<button type="button" className="activities__reset" onClick={reset}>Wyczyść filtry</button>}
            {!todayMonth&&<button type="button" className="activities__reset" onClick={()=>changeMonth(new Date())}>Bieżący miesiąc</button>}
          </div>}
          {failed&&<Feedback type="error">Nie udało się odświeżyć historii.
            <button className="pp-btn pp-btn--outline" type="button" onClick={retry}><RotateCw size={15}/>Spróbuj ponownie</button></Feedback>}
          {loading ? <DelayedSkeleton variant="list"/> :
          stats.matching.length ? <>
            <ActivityTimeline entries={stats.matching.slice(0,visible)}/>
            {stats.matching.length>visible&&<button className="activities__more" type="button" onClick={()=>setVisible(n=>n+PAGE_SIZE)}>Pokaż więcej <ChevronDown size={16}/></button>}
          </>: !failed && <div className="activities__empty">
            {hasFilters?<CalendarSearch/>:<Inbox/>}
            <h2>{hasFilters?'Brak pasujących wpisów':'Brak wpisów w tym miesiącu'}</h2>
            <p>{hasFilters?'Zmień zapytanie lub usuń wybrane filtry.':'Tutaj zobaczysz odpowiedzi gości i zmiany w wydarzeniach.'}</p>
            {hasFilters?<button type="button" onClick={reset}>Pokaż cały miesiąc</button>:
              <Link to="/dashboard/events">Przejdź do wydarzeń<ChevronRight size={16}/></Link>}
          </div>}
        </section>
      </div>}
    </div>
  );
}
