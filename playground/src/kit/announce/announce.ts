// The app's sentences for the chart's announcements and keys: the library hands over records
// (`ChartAnnouncement`, `KeymapEntry`) and writes no text (AGENTS.md rule 3).
import type {
    AnnounceFormatter,
    ChartAnnouncement,
    KeyAction,
    KeymapEntry,
} from "@poc/chart-react";

/** How a scenario names its series and says its values. */
export interface AnnounceVoice {
    readonly seriesName: (seriesId: string) => string;
    readonly x: (value: number) => string;
    readonly y: (value: number) => string;
}

const COUNT = new Intl.NumberFormat("en");

const ACTIONS: Record<KeyAction, string> = {
    "next-point": "Next point",
    "previous-point": "Previous point",
    "next-series": "Next series",
    "previous-series": "Previous series",
    "first-point": "First point",
    "last-point": "Last point",
    "page-forward": "Jump forward a tenth of the view",
    "page-back": "Jump back a tenth of the view",
    "zoom-in": "Zoom in around the focused point",
    "zoom-out": "Zoom out",
    "pan-forward": "Pan forward",
    "pan-back": "Pan back",
    select: "Select the focused point",
    "add-to-selection": "Add the focused point to the selection",
    clear: "Clear the brush, then the focus",
    child: "Into the children (or the outgoing links)",
    parent: "Up to the parent (or the link's source)",
    "next-neighbour": "On to a neighbour",
    back: "Back to the node before",
    "pan-up": "Pan up",
    "pan-down": "Pan down",
    "orbit-left": "Turn the camera left",
    "orbit-right": "Turn the camera right",
    "orbit-up": "Tilt the camera up",
    "orbit-down": "Tilt the camera down",
    "go-north": "To the nearest place north",
    "go-south": "To the nearest place south",
    "go-east": "To the nearest place east",
    "go-west": "To the nearest place west",
    "reset-view": "Back to the whole view",
};

const KEYS: Record<string, string> = {
    ArrowRight: "→",
    ArrowLeft: "←",
    ArrowDown: "↓",
    ArrowUp: "↑",
    " ": "Space",
    Escape: "Esc",
    PageDown: "Page Down",
    PageUp: "Page Up",
};

function sentence(
    voice: AnnounceVoice,
    announcement: ChartAnnouncement,
): string {
    switch (announcement.kind) {
        case "focus":
            return `${voice.seriesName(announcement.seriesId)}, ${voice.x(announcement.x)}: ${voice.y(announcement.y)}. Point ${COUNT.format(announcement.position)} of ${COUNT.format(announcement.count)}${announcement.selected ? ", selected" : ""}.`;
        case "selection":
            if (announcement.size === 0) return "Selection cleared.";
            return announcement.added
                ? `Selected ${voice.seriesName(announcement.added.seriesId)}, ${voice.x(announcement.added.x)}. ${COUNT.format(announcement.size)} selected.`
                : `${COUNT.format(announcement.size)} selected.`;
        case "viewport":
            return announcement.domain
                ? `Showing ${voice.x(announcement.domain[0])} to ${voice.x(announcement.domain[1])}.`
                : "Showing everything.";
        case "clear":
            return announcement.what === "brush"
                ? "Brush cleared."
                : "Left the points.";
        case "drill":
            return announcement.point
                ? `Showing ${voice.seriesName(announcement.point.seriesId)} ${announcement.point.index}.`
                : "Showing everything.";
        case "camera":
            return `Camera at ${Math.round((announcement.yaw * 180) / Math.PI)}°, tilted ${Math.round((announcement.pitch * 180) / Math.PI)}°.`;
    }
}

/** One row of the keymap help: the keys of an action, joined. */
export interface KeyHelp {
    readonly keys: string;
    readonly action: string;
}

function keyHelp(keymap: readonly KeymapEntry[]): KeyHelp[] {
    const byAction = new Map<KeyAction, string[]>();
    for (const entry of keymap) {
        const key = `${entry.shift ? "Shift+" : ""}${KEYS[entry.key] ?? entry.key}`;
        const keys = byAction.get(entry.action) ?? [];
        keys.push(key);
        byAction.set(entry.action, keys);
    }
    return [...byAction].map(([action, keys]) => ({
        keys: keys.join(" / "),
        action: ACTIONS[action],
    }));
}

export const announce = {
    /** the formatter `Chart.LiveRegion` takes */
    formatter:
        (voice: AnnounceVoice): AnnounceFormatter =>
        (announcement) =>
            sentence(voice, announcement),
    /** the keymap help, from the engine's keymap */
    keyHelp,
};
