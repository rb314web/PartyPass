import { tr } from '../../../i18n/tr';
// components/dashboard/EventsChart/EventsChart.tsx
import React, { useState, useEffect } from 'react';
import {
  EventService,
  EventChartData,
} from '../../../services/firebase/eventService';
import { useAuth } from '../../../hooks/useAuth';
import './EventsChart.scss';

interface EventsChartProps {
  timeFilter?: string;
}

const EventsChart: React.FC<EventsChartProps> = ({
  timeFilter = '6months',
}) => {
  const { user } = useAuth();
  const [chartData, setChartData] = useState<EventChartData[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadChartData = async () => {
      if (!user?.id) return;

      try {
        setLoading(true);
        setFailed(false);
        const data = await EventService.getEventChartData(user.id);
        setChartData(data);
      } catch (error) {
        console.error('Error loading chart data:', error);
        setFailed(true);
      } finally {
        setLoading(false);
      }
    };

    loadChartData();
  }, [user, timeFilter, attempt]);

  if (loading) {
    return (
      <div className="events-chart">
        <div className="events-chart__loading">
          <div className="events-chart__spinner"></div>
          <p>{tr('Ładowanie danych wykresu...')}</p>
        </div>
      </div>
    );
  }

  if (failed) {
    return (
      <div role="alert">
        {tr('Nie udało się pobrać danych wykresu.')}{' '}
        <button type="button" onClick={() => setAttempt(value => value + 1)}>{tr('Spróbuj ponownie')}</button>
      </div>
    );
  }

  if (!chartData || chartData.length === 0) {
    return (
      <div className="events-chart">
        <div className="events-chart__empty">
          <p>{tr('Brak danych do wyświetlenia wykresu')}</p>
        </div>
      </div>
    );
  }

  const maxEvents = Math.max(...chartData.map(d => d.events), 1); // Minimum 1 to avoid division by 0
  const maxGuests = Math.max(...chartData.map(d => d.guests), 1);

  return (
    <div className="events-chart">
      <div className="events-chart__legend">
        <div className="events-chart__legend-item">
          <div className="events-chart__legend-color events-chart__legend-color--events"></div>
          <span>{tr('Wydarzenia')}</span>
        </div>
        <div className="events-chart__legend-item">
          <div className="events-chart__legend-color events-chart__legend-color--guests"></div>
          <span>{tr('Goście')}</span>
        </div>
      </div>

      <div className="events-chart__container">
        <div className="events-chart__y-axis">
          <span>100</span>
          <span>75</span>
          <span>50</span>
          <span>25</span>
          <span>0</span>
        </div>

        <div className="events-chart__chart">
          {chartData.map((data, index) => (
            <div key={data.month} className="events-chart__bar-group">
              <div className="events-chart__bars">
                <div
                  className="events-chart__bar events-chart__bar--events"
                  style={{ height: `${(data.events / maxEvents) * 100}%` }}
                  title={tr('{{events}} wydarzeń', { events: data.events })}
                />
                <div
                  className="events-chart__bar events-chart__bar--guests"
                  style={{ height: `${(data.guests / maxGuests) * 100}%` }}
                  title={tr('{{guests}} gości', { guests: data.guests })}
                />
              </div>
              <span className="events-chart__month">{data.month}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default EventsChart;
