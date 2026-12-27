import styled from "@emotion/styled";
import { useEffect, useEffectEvent, useState, type ChangeEvent, type MouseEvent } from "react";
import type { KeyCombo, Modifier } from "../layout/types";
import { inputStyles, PanelButton } from "./controls";
import { formatCombo, groupKeys, keyLabel, MAX_MODIFIERS, MODIFIER_ORDER, recordKey, sortModifiers, type Recording } from "./keyCapture";
import { isRawKey, sendsSystemKey } from "./scanCodes";

const Box = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

const Mods = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
`;

const KeyRow = styled.div`
  display: flex;
  gap: 6px;

  & > select {
    flex: 1;
  }
`;

const KeySelect = styled.select`
  ${inputStyles}
`;

const Listening = styled.span`
  color: var(--ant-color-warning-text);
  font-size: 12px;
`;

const Sends = styled.span`
  color: var(--ant-color-text-secondary);
  font-size: 12px;
`;

const MOD_LABELS: Record<Modifier, string> = {
  lctrl: "LCtrl",
  rctrl: "RCtrl",
  lalt: "LAlt",
  ralt: "RAlt",
  lshift: "LShift",
  rshift: "RShift",
};

interface Props {
  value: KeyCombo;
  onChange: (combo: KeyCombo) => void;
  /** The key names the PC can press; null while loading. */
  keys: string[] | null;
  label?: string;
}

/**
 * A key with its modifiers: toggles, a key list, and *Record key*, which takes the next key pressed
 * on this keyboard (keyCapture.ts). While recording, keys go nowhere else, so Alt or Escape don't
 * reach the browser or the editor's shortcuts.
 */
export function KeyComboField({ value, onChange, keys, label = "Key" }: Props) {
  const [recording, setRecording] = useState(false);
  /** The last key pressed while recording that can't be sent, to say so. */
  const [unsupported, setUnsupported] = useState<string | null>(null);
  const groups = keys ? groupKeys(keys) : [];

  // Not a dependency below: recording mustn't start over (and forget a held modifier) because the parent rendered.
  const onRecorded = useEffectEvent(onChange);
  useEffect(() => {
    if (!recording) return;
    let state: Recording = { held: [] };
    const handle = (type: "down" | "up") => (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      const step = recordKey(state, type, e.code, e.timeStamp);
      if ("combo" in step) {
        onRecorded(step.combo);
        setRecording(false);
        return;
      }
      state = step.recording;
      if ("unsupported" in step) setUnsupported(e.code || e.key || "That key");
    };
    const down = handle("down");
    const up = handle("up");
    const stop = () => setRecording(false);
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", stop);
    };
  }, [recording]);

  const toggleModifier = (e: MouseEvent<HTMLButtonElement>) => {
    const modifier = e.currentTarget.dataset.modifier as Modifier;
    const has = value.modifiers.includes(modifier);
    onChange({ ...value, modifiers: sortModifiers(has ? value.modifiers.filter((m) => m !== modifier) : [...value.modifiers, modifier]) });
  };
  const pickKey = (e: ChangeEvent<HTMLSelectElement>) => onChange({ ...value, key: e.target.value });
  const toggleRecording = () => {
    setUnsupported(null);
    setRecording((r) => !r);
  };

  const full = value.modifiers.length >= MAX_MODIFIERS;
  // A raw key (recorded by scan code) isn't in the list, but the PC can send it.
  const raw = isRawKey(value.key);
  const unknown = value.key !== "" && keys !== null && !raw && !keys.includes(value.key);

  return (
    <Box>
      <KeyRow>
        <KeySelect value={value.key} onChange={pickKey} aria-label={label} aria-invalid={unknown || !value.key || undefined}>
          <option value="">{keys ? "Choose a key…" : "Loading keys…"}</option>
          {unknown && <option value={value.key}>{value.key} (unknown)</option>}
          {raw && <option value={value.key}>Recorded: {keyLabel(value.key)}</option>}
          {groups.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.keys.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </optgroup>
          ))}
        </KeySelect>
        <PanelButton type="button" onClick={toggleRecording} aria-pressed={recording}>
          {recording ? "Cancel" : "Record key"}
        </PanelButton>
      </KeyRow>
      {recording ? (
        <Listening role="status">{unsupported ? `${unsupported} can't be sent to the game. Press another key…` : "Press the key (with its modifiers) on this keyboard…"}</Listening>
      ) : (
        <Mods aria-label={`${label}: modifiers`}>
          {MODIFIER_ORDER.map((m) => {
            const on = value.modifiers.includes(m);
            return (
              <PanelButton key={m} type="button" data-modifier={m} aria-pressed={on} filled disabled={!on && full} onClick={toggleModifier}>
                {MOD_LABELS[m]}
              </PanelButton>
            );
          })}
        </Mods>
      )}
      <Sends>Sends: {formatCombo(value)}</Sends>
      {sendsSystemKey(value) && <Listening>This acts on Windows, not the game. HorizonMFD only sends it when “Block system keys” is off in the settings.</Listening>}
    </Box>
  );
}
