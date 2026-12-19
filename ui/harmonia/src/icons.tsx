import type { SVGProps } from "react";

/** Line icons: 24×24, stroked with the current colour. */
function Icon({ children, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      width={20}
      height={20}
      {...props}
    >
      {children}
    </svg>
  );
}

type Props = SVGProps<SVGSVGElement>;

export const LogoIcon = (props: Props) => (
  <Icon strokeWidth={1.9} {...props}>
    <path d="M12 2.5 3.5 7v10l8.5 4.5 8.5-4.5V7z" />
    <path d="m3.5 7 8.5 4.5L20.5 7M12 11.5v10" />
    <path d="m7.75 4.75 8.5 4.5v4.5" />
  </Icon>
);

export const HomeIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M3.5 10.5 12 3.5l8.5 7V20a1 1 0 0 1-1 1H15v-6h-6v6H4.5a1 1 0 0 1-1-1z" />
  </Icon>
);

export const InboxIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M3.5 13.5h5l1.5 2.5h4l1.5-2.5h5" />
    <path d="M5.5 5h13l2 8.5V19a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-5.5z" />
  </Icon>
);

export const FolderIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M3.5 6.5a1 1 0 0 1 1-1H9l2 2.5h8.5a1 1 0 0 1 1 1V18.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z" />
  </Icon>
);

export const AgentIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="4.5" y="8" width="15" height="11" rx="2" />
    <path d="M12 8V4.5M9 13v1.5M15 13v1.5M2.5 13.5h2M19.5 13.5h2" />
  </Icon>
);

export const LayersIcon = (props: Props) => (
  <Icon {...props}>
    <path d="m12 3.5 8.5 4.5-8.5 4.5L3.5 8z" />
    <path d="m3.5 12 8.5 4.5 8.5-4.5M3.5 16l8.5 4.5 8.5-4.5" />
  </Icon>
);

export const UsersIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.75a3.5 3.5 0 0 1 0 6.5M18 14.5a6.5 6.5 0 0 1 3.5 5.5" />
  </Icon>
);

export const SettingsIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2.75 14 5l3-.4.9 2.9 2.6 1.5-1 2.8 1 2.8-2.6 1.5-.9 2.9-3-.4-2 2.25L10 19l-3 .4-.9-2.9-2.6-1.5 1-2.8-1-2.8 2.6-1.5.9-2.9 3 .4z" />
  </Icon>
);

export const ChevronDownIcon = (props: Props) => (
  <Icon {...props}>
    <path d="m6 9 6 6 6-6" />
  </Icon>
);

export const ArrowUpRightIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M7 17 17 7M8 7h9v9" />
  </Icon>
);

export const LifebuoyIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="3.5" />
    <path d="m6 6 3.5 3.5M14.5 14.5 18 18M18 6l-3.5 3.5M9.5 14.5 6 18" />
  </Icon>
);

export const PanelIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="3.5" y="4" width="17" height="16" rx="2" />
    <path d="M9.5 4v16M15.5 10l-2 2 2 2" />
  </Icon>
);

export const MenuIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </Icon>
);

export const SunIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" />
  </Icon>
);

export const MoonIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
  </Icon>
);

export const MonitorIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="3" y="4.5" width="18" height="12" rx="1.5" />
    <path d="M8.5 20.5h7M12 16.5v4" />
  </Icon>
);

export const ChevronLeftIcon = (props: Props) => (
  <Icon {...props}>
    <path d="m15 6-6 6 6 6" />
  </Icon>
);

export const MoreIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="5.5" cy="12" r=".75" fill="currentColor" />
    <circle cx="12" cy="12" r=".75" fill="currentColor" />
    <circle cx="18.5" cy="12" r=".75" fill="currentColor" />
  </Icon>
);

export const DashboardIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="4" y="4" width="6.5" height="7.5" rx="1" />
    <rect x="13.5" y="4" width="6.5" height="4.5" rx="1" />
    <rect x="13.5" y="11.5" width="6.5" height="8.5" rx="1" />
    <rect x="4" y="14.5" width="6.5" height="5.5" rx="1" />
  </Icon>
);

export const BuildingIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M4.5 20.5V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v15.5M14.5 9.5h4a1 1 0 0 1 1 1v10M3 20.5h18" />
    <path d="M8 8h3M8 11.5h3M8 15h3M17 13.5v.01M17 17v.01" />
  </Icon>
);

export const HierarchyIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="9" y="3.5" width="6" height="5" rx="1" />
    <rect x="3.5" y="15.5" width="6" height="5" rx="1" />
    <rect x="14.5" y="15.5" width="6" height="5" rx="1" />
    <path d="M12 8.5V12M6.5 15.5V12h11v3.5" />
  </Icon>
);

export const IdBadgeIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="4.5" y="3.5" width="15" height="17" rx="2" />
    <circle cx="12" cy="10.5" r="2.5" />
    <path d="M8 17a4 4 0 0 1 8 0M10 3.5v2h4v-2" />
  </Icon>
);

export const KeyIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="8" cy="15" r="4.5" />
    <path d="m11.25 11.75 8.75-8.75M17 6l2.5 2.5M14.5 8.5 16.5 10.5" />
  </Icon>
);

export const BriefcaseIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="3.5" y="7" width="17" height="12.5" rx="2" />
    <path d="M9 7V5.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V7M3.5 12.5h17" />
  </Icon>
);

export const WindowIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
    <path d="M3.5 9h17M9 9v10.5" />
  </Icon>
);

export const CouncilIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="2.5" />
    <circle cx="12" cy="4.5" r="1.75" />
    <circle cx="5" cy="16" r="1.75" />
    <circle cx="19" cy="16" r="1.75" />
    <path d="M12 6.25v3.25M6.5 15l3.4-1.75M17.5 15l-3.4-1.75" />
  </Icon>
);

export const PuzzleIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M9.5 4.5a2 2 0 0 1 4 0V6h4a1 1 0 0 1 1 1v4h-1.5a2 2 0 0 0 0 4h1.5v4a1 1 0 0 1-1 1h-4v-1.5a2 2 0 0 0-4 0V20h-4a1 1 0 0 1-1-1v-4H6a2 2 0 0 0 0-4H4.5V7a1 1 0 0 1 1-1h4z" />
  </Icon>
);

export const FlaskIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M9.5 3.5h5M10 3.5v6L4.75 18.5a1.3 1.3 0 0 0 1.1 2h12.3a1.3 1.3 0 0 0 1.1-2L14 9.5v-6M7.5 15h9" />
  </Icon>
);

export const RocketIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M14 4.5c2.5-1 5-1 5.5-.5s.5 3-.5 5.5L13 15.5 8.5 11z" />
    <path d="M8.5 11 5 10.5l2.5-3h4M13 15.5l.5 3.5 3-2.5v-4M6.5 15.5c-1.5.5-2.5 2.5-2.5 4.5 2 0 4-1 4.5-2.5" />
    <circle cx="15.5" cy="8.5" r="1.25" />
  </Icon>
);

export const BookIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M12 6.5c-1.5-1.5-4-2-8-2V18c4 0 6.5.5 8 2 1.5-1.5 4-2 8-2V4.5c-4 0-6.5.5-8 2zM12 6.5V20" />
  </Icon>
);

export const TagIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M3.5 4.5v6.1a1 1 0 0 0 .3.7l8.9 8.9a1 1 0 0 0 1.4 0l5.6-5.6a1 1 0 0 0 0-1.4l-8.9-8.9a1 1 0 0 0-.7-.3H4.5a1 1 0 0 0-1 1z" />
    <circle cx="8" cy="8" r="1.25" />
  </Icon>
);

export const ClipboardCheckIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="5" y="5" width="14" height="16" rx="2" />
    <path d="M9 5V3.5h6V5M9 13l2 2 4-4" />
  </Icon>
);

export const ZapIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M13 3 5 13.5h6L10.5 21 19 10.5h-6z" />
  </Icon>
);

export const HelpIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M9.75 9.5a2.25 2.25 0 1 1 3.1 2.1c-.5.2-.85.7-.85 1.25V13.5M12 16.75v.01" />
  </Icon>
);

export const ChevronRightIcon = (props: Props) => (
  <Icon {...props}>
    <path d="m9 6 6 6-6 6" />
  </Icon>
);

export const ArrowRightIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Icon>
);

export const PlusIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);

export const AlertIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M10.3 4.2 2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z" />
    <path d="M12 9.5v4M12 17v.01" />
  </Icon>
);

export const PulseIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M3 12h4l2.5-6 5 12 2.5-6h4" />
  </Icon>
);

export const ShieldCheckIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M12 3.5 5 6v5.5c0 4.25 3 7.75 7 9 4-1.25 7-4.75 7-9V6z" />
    <path d="m9 12 2 2 4-4" />
  </Icon>
);

export const SearchIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4.5 4.5" />
  </Icon>
);

export const FilterIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M4 7h16M7 12h10M10 17h4" />
  </Icon>
);

export const CloseIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Icon>
);

export const CalendarIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </Icon>
);

export const TargetIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="2.5" />
  </Icon>
);

export const CheckCircleIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="m8.5 12 2.5 2.5 4.5-5" />
  </Icon>
);

export const GridIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="4" y="4" width="7" height="7" rx="1" />
    <rect x="13" y="4" width="7" height="7" rx="1" />
    <rect x="4" y="13" width="7" height="7" rx="1" />
    <rect x="13" y="13" width="7" height="7" rx="1" />
  </Icon>
);

export const ListIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
  </Icon>
);

export const WorkflowIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="3.5" y="4" width="7" height="6" rx="1.5" />
    <rect x="13.5" y="14" width="7" height="6" rx="1.5" />
    <path d="M7 10v3a2 2 0 0 0 2 2h4.5" />
  </Icon>
);

export const PlugIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M7 3.5v4M12 3.5v4M5 7.5h9v3a4.5 4.5 0 0 1-9 0zM9.5 15v2.5a3 3 0 0 0 3 3h1a3 3 0 0 0 3-3v-7" />
    <path d="M15 6.5h3M15 10.5h3M18 4.5v8" />
  </Icon>
);

export const ChipIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="6" y="6" width="12" height="12" rx="1.5" />
    <rect x="9.5" y="9.5" width="5" height="5" rx=".5" />
    <path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" />
  </Icon>
);

export const ShieldIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M12 3.5 5 6v5.5c0 4.25 3 7.75 7 9 4-1.25 7-4.75 7-9V6z" />
  </Icon>
);

export const UserCogIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="9.5" cy="8" r="3.5" />
    <path d="M3 20a6.5 6.5 0 0 1 9.5-5.75" />
    <circle cx="17.5" cy="17.5" r="2" />
    <path d="M17.5 13.5v2M17.5 19.5v2M13.5 17.5h2M19.5 17.5h2" />
  </Icon>
);

export const SlidersIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="17" r="2" />
  </Icon>
);

export const BranchIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="6.5" cy="18" r="2" />
    <circle cx="6.5" cy="6" r="2" />
    <circle cx="17.5" cy="7.5" r="2" />
    <path d="M6.5 8v8M17.5 9.5c0 4-5.5 4-9.5 7.25" />
  </Icon>
);
