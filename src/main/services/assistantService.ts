import { Notification, shell } from 'electron';
import os from 'node:os';
import type { CalendarEvent, ReminderItem } from '../../shared/types';
import type { BumbleBeeDatabase } from './db';
import type { RealtimeHub } from './wsHub';

const WEATHER_CODES: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Slight snow',
  80: 'Rain showers',
  95: 'Thunderstorm',
};

export class AssistantService {
  private reminderTimer: NodeJS.Timeout | null = null;

  constructor(private db: BumbleBeeDatabase, private hub: RealtimeHub) {}

  public startReminderTicker(onSpeak?: (text: string) => void): void {
    if (this.reminderTimer) return;
    this.reminderTimer = setInterval(() => {
      const now = Date.now();
      const pending = this.db.listReminders(false);
      for (const r of pending) {
        if (r.notified) continue;
        const due = Date.parse(r.dueAt);
        if (!Number.isNaN(due) && due <= now) {
          this.db.markReminderNotified(r.id);
          this.hub.emit({ type: 'reminder:fired', payload: { ...r, notified: true } });
          this.hub.log('system', 'info', 'Reminder Due', r.title);
          try {
            if (Notification.isSupported()) {
              new Notification({
                title: 'Bumble Bee Reminder',
                body: r.title,
              }).show();
            }
          } catch {
            // ignore in headless/test
          }
          onSpeak?.(`Reminder: ${r.title}`);
        }
      }
    }, 10000);
  }

  public stop(): void {
    if (this.reminderTimer) {
      clearInterval(this.reminderTimer);
      this.reminderTimer = null;
    }
  }

  public async getWeather(city: string): Promise<{
    location: string;
    temperatureC: number;
    feelsLikeC: number;
    windKmh: number;
    condition: string;
    humidityPercent: number;
  }> {
    const geoRes = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`,
      { signal: AbortSignal.timeout(10000) }
    );
    const geoJson = (await geoRes.json()) as {
      results?: Array<{ name: string; country?: string; latitude: number; longitude: number }>;
    };
    const place = geoJson.results?.[0];
    if (!place) {
      throw new Error(`Could not find weather location: ${city}`);
    }

    const wxRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m`,
      { signal: AbortSignal.timeout(10000) }
    );
    const wxJson = (await wxRes.json()) as {
      current?: {
        temperature_2m: number;
        relative_humidity_2m: number;
        apparent_temperature: number;
        weather_code: number;
        wind_speed_10m: number;
      };
    };

    const c = wxJson.current;
    if (!c) throw new Error('Weather data unavailable');
    return {
      location: `${place.name}${place.country ? ', ' + place.country : ''}`,
      temperatureC: c.temperature_2m,
      feelsLikeC: c.apparent_temperature,
      windKmh: c.wind_speed_10m,
      condition: WEATHER_CODES[c.weather_code] || `Code ${c.weather_code}`,
      humidityPercent: c.relative_humidity_2m,
    };
  }

  public async composeEmailDraft(to: string, subject: string, body: string): Promise<{ openedMailClient: boolean; mailtoUrl: string }> {
    const mailtoUrl = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    await shell.openExternal(mailtoUrl);
    return { openedMailClient: true, mailtoUrl };
  }

  public exportCalendarToIcs(events: CalendarEvent[]): string {
    const fmt = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Bumble Bee AI//Windows Assistant//EN'];
    for (const ev of events) {
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${ev.id}@bumblebee.local`);
      lines.push(`DTSTART:${fmt(ev.startAt)}`);
      lines.push(`DTEND:${fmt(ev.endAt)}`);
      lines.push(`SUMMARY:${ev.title.replace(/\n/g, ' ')}`);
      if (ev.location) lines.push(`LOCATION:${ev.location.replace(/\n/g, ' ')}`);
      if (ev.description) lines.push(`DESCRIPTION:${ev.description.replace(/\n/g, '\\n')}`);
      lines.push('END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    return lines.join('\r\n');
  }

  public async buildDailyBriefing(city = 'New Delhi'): Promise<{
    greeting: string;
    date: string;
    weather: string;
    pendingReminders: ReminderItem[];
    todayEvents: CalendarEvent[];
    systemSummary: string;
  }> {
    const hour = new Date().getHours();
    const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    const userMem = this.db.listMemories('name')[0];
    const nameSuffix = userMem ? `, ${userMem.value}` : '';

    let weatherText = 'Weather unavailable offline.';
    try {
      const preferredCity = this.db.listMemories('city')[0]?.value || city;
      const w = await this.getWeather(preferredCity);
      weatherText = `${w.location}: ${w.temperatureC}°C (feels like ${w.feelsLikeC}°C), ${w.condition}, humidity ${w.humidityPercent}%, wind ${w.windKmh} km/h.`;
    } catch {
      // keep offline summary
    }

    const pendingReminders = this.db.listReminders(false).slice(0, 8);
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const todayEvents = this.db.listEvents().filter((e) => e.startAt.startsWith(todayPrefix));
    const totalRamGb = (os.totalmem() / 1024 ** 3).toFixed(1);
    const freeRamGb = (os.freemem() / 1024 ** 3).toFixed(1);

    return {
      greeting: `${greeting}${nameSuffix}.`,
      date: new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }),
      weather: weatherText,
      pendingReminders,
      todayEvents,
      systemSummary: `Host ${os.hostname()} online • ${freeRamGb} GB / ${totalRamGb} GB RAM free.`,
    };
  }
}

