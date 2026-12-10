// Line icons from the redesign mockups. Decorative: the control that holds one must carry the label.
const Svg = ({ children }: { children: React.ReactNode }) => (
  <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">{children}</svg>
);

export const SearchIcon = () => <Svg><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></Svg>;
export const MoreIcon = () => <Svg><circle cx="5" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="19" cy="12" r="1.2" /></Svg>;
export const BookIcon = () => <Svg><path d="M3 5.5C6 4 9 4 12 6c3-2 6-2 9-.5V19c-3-1.5-6-1.5-9 .5-3-2-6-2-9-.5z" /><path d="M12 6v13.5" /></Svg>;
export const StarIcon = () => <Svg><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" /></Svg>;
export const ChevronIcon = () => <Svg><path d="M9 6l6 6-6 6" /></Svg>;
// While it is speaking, three arcs pulse beside the cone (N4); the still icon keeps its two.
export const SpeakerIcon = ({ speaking = false }: { speaking?: boolean }) => speaking ? (
  <svg className="ui-icon spk-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" data-speaking="">
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
    <path className="spk-arc" d="M14.5 10a3 3 0 0 1 0 4" />
    <path className="spk-arc" d="M16.8 7.8a6 6 0 0 1 0 8.4" />
    <path className="spk-arc" d="M19.1 5.6a9 9 0 0 1 0 12.8" />
  </svg>
) : <Svg><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /></Svg>;
export const SunIcon = () => <Svg><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5" /></Svg>;
export const CardsIcon = () => <Svg><rect x="4" y="6" width="13" height="15" rx="2" /><path d="M8 3h10a2 2 0 0 1 2 2v12" /></Svg>;
export const CloseIcon = () => <Svg><path d="M6 6l12 12M18 6L6 18" /></Svg>;
export const CompassIcon = () => <Svg><circle cx="12" cy="12" r="8.5" /><path d="M15.5 8.5l-2 5-5 2 2-5z" /></Svg>;
export const DiceIcon = () => <Svg><rect x="4" y="4" width="16" height="16" rx="3" /><circle cx="9" cy="9" r="1.1" /><circle cx="15" cy="15" r="1.1" /><circle cx="15" cy="9" r="1.1" /><circle cx="9" cy="15" r="1.1" /></Svg>;
// Four letter tiles, two by two: the Duel.
export const PlayIcon = () => <Svg><rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1.5" /><rect x="13" y="3.5" width="7.5" height="7.5" rx="1.5" /><rect x="3.5" y="13" width="7.5" height="7.5" rx="1.5" /><rect x="13" y="13" width="7.5" height="7.5" rx="1.5" /></Svg>;
export const MicIcon = () => <Svg><rect x="9" y="3.5" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5M9 20.5h6" /></Svg>;
// An arrow leaving a tray: Share.
export const ShareIcon = () => <Svg><path d="M12 14.5V3.5M8 7.5l4-4 4 4" /><path d="M7 10.5H5.5v9h13v-9H17" /></Svg>;
