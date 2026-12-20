import React from 'react';
import { addMonths, format, getDaysInMonth, getISODay, isSameMonth, isToday } from 'date-fns';
import { pl } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, CalendarDays, Users, Check } from 'lucide-react';
import type { Activity } from '../../../types';
import { Selection, summarize } from './activityModel';

type Summary = ReturnType<typeof summarize>;
type Props = {
  month: Date;
  day: number | null;
  changeMonth: (month: Date) => void;
  selectDay: (day: number | null) => void;
  selection: Selection;
  selectType: (type: Selection) => void;
  stats: Summary;
  loading: boolean;
};

const statuses = [
  ['guest_accepted','Potwierdzenia','mint'],
  ['guest_maybe','Może','amber'],
  ['guest_declined','Odmowy','rose'],
  ['guest_response','Inne odpowiedzi','blue'],
] as const;

export function ActivitySummary({month,day,changeMonth,selectDay,selection,selectType,stats,loading}: Props) {
  const current = isSameMonth(month,new Date());
  const total = stats.categoryCounts.guest;
  const count = (type: Activity['type']) => stats.typeCounts.get(type) ?? 0;
  return (
    <aside className="activities__summary" aria-label="Podsumowanie aktywności">
      <section className="activities__calendar">
        <div className="activities__month">
          <h2><CalendarDays size={18} aria-hidden />{format(month,'LLLL yyyy',{locale:pl})}</h2>
          <div>
            <button type="button" aria-label="Poprzedni miesiąc" onClick={()=>changeMonth(addMonths(month,-1))}><ChevronLeft size={17}/></button>
            <button type="button" aria-label="Następny miesiąc" disabled={current} onClick={()=>changeMonth(addMonths(month,1))}><ChevronRight size={17}/></button>
          </div>
        </div>
        <div className="activities__grid">
          {['Pn','Wt','Śr','Cz','Pt','Sb','Nd'].map(d=><span key={d}>{d}</span>)}
          {Array.from({length: getDaysInMonth(month)},(_,i)=>{
            const number=i+1;
            const date=new Date(month.getFullYear(),month.getMonth(),number);
            const value=stats.dayCounts.get(number) || 0;
            const label=format(date,'d MMMM yyyy',{locale:pl})+' · '+value;
            return <button key={number} type="button" style={i===0?{gridColumnStart:getISODay(month)}:undefined}
               aria-label={label} title={label} aria-current={isToday(date)?'date':undefined}
               disabled={!value || loading} aria-pressed={day===number}
               data-level={!value?0:value===1?1:value<5?2:3}
               onClick={()=>selectDay(day===number?null:number)}>{number}</button>
          })}
        </div>
        <div className="activities__legend">
          {day !== null ? <button type="button" onClick={()=>selectDay(null)}>Cały miesiąc</button> :
          !current ? <button type="button" onClick={()=>changeMonth(new Date())}>Bieżący miesiąc</button> : <span>Liczba wpisów</span>}
          <span><i data-level="1"/>1<i data-level="2"/>2–4<i data-level="3"/>5+</span>
        </div>
      </section>
      <section className="activities__responses">
        <div className="activities__section-heading">
          <h2><Users size={18} aria-hidden/>Odpowiedzi RSVP</h2>
          <strong>{loading?'–':total}</strong>
        </div>
        <div className="activities__distribution" aria-hidden>
          {statuses.map(([type,,tone])=>count(type)>0 ?
            <span key={type} className={'tone-'+tone} style={{flex:count(type)}}/>:null)}
        </div>
        {statuses.map(([type,label,tone])=>type==='guest_response' && !count(type) ? null :
          <button key={type} type="button" aria-pressed={selection===type} disabled={loading||(!count(type)&&selection!==type)}
            onClick={()=>selectType(selection===type?'all':type)}>
            <i className={'tone-'+tone}/>{label}
            {selection===type&&<Check size={15} aria-hidden/>}
            <strong>{loading?'–':count(type)}</strong>
          </button>)}
      </section>
    </aside>
  );
}
