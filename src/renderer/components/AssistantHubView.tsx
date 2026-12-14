import React, { useState } from 'react';
import {
  Bell,
  Brain,
  Calendar,
  CheckSquare,
  Download,
  FileText,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { CalendarEvent, MemoryItem, NoteItem, ReminderItem } from '../../shared/types';

interface AssistantHubViewProps {
  memories: MemoryItem[];
  reminders: ReminderItem[];
  events: CalendarEvent[];
  notes: NoteItem[];
  onRefresh: () => Promise<void>;
}

export const AssistantHubView: React.FC<AssistantHubViewProps> = ({
  memories,
  reminders,
  events,
  notes,
  onRefresh,
}) => {
  const [remTitle, setRemTitle] = useState('');
  const [remMins, setRemMins] = useState(15);

  const [evTitle, setEvTitle] = useState('');
  const [evStart, setEvStart] = useState(() => new Date(Date.now() + 3600000).toISOString().slice(0, 16));
  const [evLoc, setEvLoc] = useState('');

  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');

  const [memKey, setMemKey] = useState('');
  const [memVal, setMemVal] = useState('');
  const [memCat, setMemCat] = useState<MemoryItem['category']>('preference');
  const [memFilter, setMemFilter] = useState('');

  const addReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim()) return;
    const due = new Date(Date.now() + remMins * 60000).toISOString();
    await window.bumbleBee.addReminder(remTitle.trim(), due, 'normal');
    setRemTitle('');
    await onRefresh();
  };

  const addEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evTitle.trim()) return;
    const startIso = new Date(evStart).toISOString();
    const endIso = new Date(Date.parse(startIso) + 3600000).toISOString();
    await window.bumbleBee.addEvent({
      title: evTitle.trim(),
      startAt: startIso,
      endAt: endIso,
      location: evLoc.trim(),
      description: '',
    });
    setEvTitle('');
    setEvLoc('');
    await onRefresh();
  };

  const exportIcs = async () => {
    const ics = (await window.bumbleBee.exportCalendarIcs()) as string;
    const blob = new Blob([ics], { type: 'text/calendar' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bumblebee-calendar.ics';
    a.click();
    URL.revokeObjectURL(url);
  };

  const saveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteContent.trim()) return;
    await window.bumbleBee.saveNote(noteTitle.trim(), noteContent.trim(), []);
    setNoteTitle('');
    setNoteContent('');
    await onRefresh();
  };

  const saveMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memKey.trim() || !memVal.trim()) return;
    await window.bumbleBee.upsertMemory(memKey.trim(), memVal.trim(), memCat);
    setMemKey('');
    setMemVal('');
    await onRefresh();
  };

  const filteredMemories = memories.filter(
    (m) =>
      !memFilter.trim() ||
      m.key.toLowerCase().includes(memFilter.toLowerCase()) ||
      m.value.toLowerCase().includes(memFilter.toLowerCase())
  );

  return (
    <div className="grid grid-cols-12 gap-4 h-full min-h-0">
      {/* Reminders & Tasks */}
      <div className="col-span-6 hud-panel rounded-2xl p-4 flex flex-col min-h-0">
        <h3 className="text-xs font-mono uppercase tracking-widest text-amber-bee flex items-center gap-2 mb-3">
          <Bell className="w-4 h-4" />
          <span>Reminders & Tasks ({reminders.filter((r) => !r.completed).length} active)</span>
        </h3>
        <form onSubmit={addReminder} className="flex gap-2 mb-3">
          <input
            value={remTitle}
            onChange={(e) => setRemTitle(e.target.value)}
            placeholder="Reminder title..."
            className="flex-1 bg-black/50 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-amber-bee"
          />
          <input
            type="number"
            min={1}
            max={10080}
            value={remMins}
            onChange={(e) => setRemMins(Number(e.target.value))}
            className="w-20 bg-black/50 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"
            title="Minutes from now"
          />
          <button type="submit" className="px-3 py-1.5 rounded-lg bg-amber-bee text-black text-xs font-semibold flex items-center gap-1">
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </form>
        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {reminders.map((r) => (
            <div key={r.id} className="flex items-center justify-between p-2.5 rounded-xl bg-black/40 border border-slate-800">
              <button
                onClick={async () => {
                  await window.bumbleBee.toggleReminder(r.id, !r.completed);
                  await onRefresh();
                }}
                className="flex items-center gap-2 text-left min-w-0 flex-1"
              >
                <CheckSquare className={`w-4 h-4 shrink-0 ${r.completed ? 'text-emerald-400' : 'text-slate-500'}`} />
                <div className="min-w-0">
                  <div className={`text-xs font-medium truncate ${r.completed ? 'line-through text-slate-500' : 'text-slate-100'}`}>
                    {r.title}
                  </div>
                  <div className="text-[10px] font-mono text-slate-400">Due {new Date(r.dueAt).toLocaleString()}</div>
                </div>
              </button>
              <button
                onClick={async () => {
                  await window.bumbleBee.deleteReminder(r.id);
                  await onRefresh();
                }}
                className="p-1 text-slate-500 hover:text-red-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Calendar */}
      <div className="col-span-6 hud-panel-cyan rounded-2xl p-4 flex flex-col min-h-0">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-mono uppercase tracking-widest text-arc-cyan flex items-center gap-2">
            <Calendar className="w-4 h-4" />
            <span>Calendar Schedule</span>
          </h3>
          <button
            onClick={exportIcs}
            className="flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-lg bg-arc-cyan/15 text-arc-cyan border border-arc-cyan/30 hover:bg-arc-cyan/25"
          >
            <Download className="w-3 h-3" />
            <span>Export .ics</span>
          </button>
        </div>
        <form onSubmit={addEvent} className="grid grid-cols-12 gap-2 mb-3">
          <input
            value={evTitle}
            onChange={(e) => setEvTitle(e.target.value)}
            placeholder="Event title..."
            className="col-span-5 bg-black/50 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-arc-cyan"
          />
          <input
            type="datetime-local"
            value={evStart}
            onChange={(e) => setEvStart(e.target.value)}
            className="col-span-4 bg-black/50 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"
          />
          <input
            value={evLoc}
            onChange={(e) => setEvLoc(e.target.value)}
            placeholder="Location"
            className="col-span-2 bg-black/50 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"
          />
          <button type="submit" className="col-span-1 rounded-lg bg-arc-cyan text-black font-semibold text-xs flex items-center justify-center">
            <Plus className="w-3.5 h-3.5" />
          </button>
        </form>
        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {events.map((ev) => (
            <div key={ev.id} className="flex items-center justify-between p-2.5 rounded-xl bg-black/40 border border-slate-800">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-100">{ev.title}</div>
                <div className="text-[10px] font-mono text-slate-400">
                  {new Date(ev.startAt).toLocaleString()} {ev.location ? `• ${ev.location}` : ''}
                </div>
              </div>
              <button
                onClick={async () => {
                  await window.bumbleBee.deleteEvent(ev.id);
                  await onRefresh();
                }}
                className="p-1 text-slate-500 hover:text-red-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Notes & Word Document Export */}
      <div className="col-span-6 hud-panel rounded-2xl p-4 flex flex-col min-h-0">
        <h3 className="text-xs font-mono uppercase tracking-widest text-amber-bee flex items-center gap-2 mb-3">
          <FileText className="w-4 h-4" />
          <span>Notes & Word Documents</span>
        </h3>
        <form onSubmit={saveNote} className="space-y-2 mb-3">
          <input
            value={noteTitle}
            onChange={(e) => setNoteTitle(e.target.value)}
            placeholder="Note / Document title..."
            className="w-full bg-black/50 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-amber-bee"
          />
          <textarea
            rows={2}
            value={noteContent}
            onChange={(e) => setNoteContent(e.target.value)}
            placeholder="Write a note or report draft..."
            className="w-full bg-black/50 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-amber-bee"
          />
          <button type="submit" className="px-3 py-1.5 rounded-lg bg-amber-bee text-black text-xs font-semibold">
            Save Note
          </button>
        </form>
        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {notes.map((n) => (
            <div key={n.id} className="p-2.5 rounded-xl bg-black/40 border border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100">{n.title}</span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => window.bumbleBee.createWordDocFromNote(n.title, n.content)}
                    className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/40 hover:bg-blue-500/30"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Open in Word (.docx)</span>
                  </button>
                  <button
                    onClick={async () => {
                      await window.bumbleBee.deleteNote(n.id);
                      await onRefresh();
                    }}
                    className="p-1 text-slate-500 hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <p className="text-xs text-slate-400 mt-1 line-clamp-2 whitespace-pre-wrap">{n.content}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Inspectable Local Memory System */}
      <div className="col-span-6 hud-panel-cyan rounded-2xl p-4 flex flex-col min-h-0">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-mono uppercase tracking-widest text-arc-cyan flex items-center gap-2">
            <Brain className="w-4 h-4" />
            <span>Local SQLite Memory Inspector ({memories.length})</span>
          </h3>
          <div className="flex items-center gap-1.5 bg-black/50 border border-slate-700 rounded-lg px-2 py-1">
            <Search className="w-3 h-3 text-slate-400" />
            <input
              value={memFilter}
              onChange={(e) => setMemFilter(e.target.value)}
              placeholder="Filter..."
              className="bg-transparent text-xs text-white outline-none w-28"
            />
          </div>
        </div>

        <form onSubmit={saveMemory} className="grid grid-cols-12 gap-2 mb-3">
          <input
            value={memKey}
            onChange={(e) => setMemKey(e.target.value)}
            placeholder="Key (e.g. name, city)"
            className="col-span-4 bg-black/50 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
          />
          <input
            value={memVal}
            onChange={(e) => setMemVal(e.target.value)}
            placeholder="Value..."
            className="col-span-4 bg-black/50 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
          />
          <select
            value={memCat}
            onChange={(e) => setMemCat(e.target.value as MemoryItem['category'])}
            className="col-span-3 bg-black/50 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"
          >
            <option value="preference">preference</option>
            <option value="fact">fact</option>
            <option value="contact">contact</option>
            <option value="workflow">workflow</option>
          </select>
          <button type="submit" className="col-span-1 rounded-lg bg-arc-cyan text-black font-semibold text-xs flex items-center justify-center">
            <Plus className="w-3.5 h-3.5" />
          </button>
        </form>

        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {filteredMemories.map((m) => (
            <div key={m.id} className="flex items-center justify-between p-2.5 rounded-xl bg-black/40 border border-slate-800">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-arc-cyan/15 text-arc-cyan uppercase">
                    {m.category}
                  </span>
                  <span className="text-xs font-semibold text-slate-100">{m.key}</span>
                </div>
                <div className="text-xs text-slate-300 mt-0.5">{m.value}</div>
              </div>
              <button
                onClick={async () => {
                  await window.bumbleBee.deleteMemory(m.id);
                  await onRefresh();
                }}
                className="p-1 text-slate-500 hover:text-red-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

