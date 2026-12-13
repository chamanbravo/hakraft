import { TicketCatalog } from './components/TicketCatalog';
import { CalendarIcon, ClockIcon, DoorIcon } from './components/icons';

interface EventDetails {
  name: string;
  dayLabel: string;
  showTimeLabel: string;
  doorsTimeLabel: string;
}

// Event details are hard-coded for now — a future API endpoint can replace this.
const EVENT: EventDetails = {
  name: 'Live at the Garden — Night of Hits',
  dayLabel: 'Saturday',
  showTimeLabel: 'Show 8:00 PM',
  doorsTimeLabel: 'Doors 7:00 PM',
};

export function App(): JSX.Element {
  return (
    <div className="min-h-full bg-surface">
      <header className="bg-headerBg text-white">
        <div className="mx-auto w-full max-w-page px-8 pt-14 pb-12">
          <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
            <p className="font-semibold uppercase tracking-eyebrow text-accentLight">
              Concert Booking
            </p>
            <p className="text-headerSub">Mocked user · Prices in USD</p>
          </div>
          <h1
            className="mt-8 font-heading font-bold leading-[1.05] tracking-[-0.02em]"
            style={{ fontSize: 'clamp(36px, 5vw, 60px)' }}
          >
            {EVENT.name}
          </h1>
          <div className="mt-7 flex flex-wrap gap-3">
            <HeaderPill icon={<CalendarIcon />} label={EVENT.dayLabel} />
            <HeaderPill icon={<ClockIcon />} label={EVENT.showTimeLabel} />
            <HeaderPill icon={<DoorIcon />} label={EVENT.doorsTimeLabel} />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-page px-8 pt-10 pb-16">
        <TicketCatalog />
      </main>
    </div>
  );
}

function HeaderPill({ icon, label }: { icon: JSX.Element; label: string }): JSX.Element {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-headerPillBorder px-[14px] py-2 text-[14px] text-white">
      <span className="text-accentLight">{icon}</span>
      {label}
    </span>
  );
}
