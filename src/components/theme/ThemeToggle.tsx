import { Check, Monitor, Moon, Palette, Sun } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTheme } from "@/components/theme/ThemeProvider";
import type { ThemeMode } from "@/lib/theme";

const MODES: { id: ThemeMode; label: string; Icon: typeof Sun }[] = [
  { id: "light", label: "Light", Icon: Sun },
  { id: "dark", label: "Dark", Icon: Moon },
  { id: "system", label: "System", Icon: Monitor },
];

/** The one Light / Dark / System switch in each top bar. */
export function ThemeToggle({
  showAppearanceLink = false,
  size = "sm",
}: {
  showAppearanceLink?: boolean;
  size?: "sm" | "icon";
}) {
  const { appearance, resolved, save } = useTheme();
  const Current = appearance.mode === "system" ? Monitor : resolved === "dark" ? Moon : Sun;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size={size} aria-label={`Theme: ${appearance.mode}. Change theme`}>
          <Current />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        {MODES.map(({ id, label, Icon }) => (
          <DropdownMenuItem key={id} onSelect={() => save({ ...appearance, mode: id })} aria-checked={appearance.mode === id} role="menuitemradio">
            <Icon /> {label}
            {appearance.mode === id && <Check className="ml-auto" />}
          </DropdownMenuItem>
        ))}
        {showAppearanceLink && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link to="/account" hash="appearance"><Palette /> Colours & layout…</Link>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
