import styled from "@emotion/styled";
import { Button, Card, Checkbox, Flex, Form, Radio, Typography } from "antd";
import type { ComponentProps } from "react";
import { SETTING_LABELS, type UpdateChannel } from "./useSettings";
import type { UpdateState } from "./useUpdates";

const Version = styled.span`
  margin-left: 8px;
  color: var(--ant-color-text-secondary);
`;

type Choice = Exclude<UpdateChannel, "auto">;

interface Props {
  /** Null until loaded. */
  state: UpdateState | null;
  /** Why the state couldn't be loaded, or a check not started. */
  error: string | null;
  onCheck: () => void;
  onInstall: () => void;
  installing: boolean;
  checkForUpdates: boolean;
  onCheckForUpdates: (value: boolean) => void;
  /** The checkbox's hint and error. */
  checkItem: Pick<ComponentProps<typeof Form.Item>, "help" | "extra" | "validateStatus">;
  /** As in the form, and as saved. */
  channel: UpdateChannel;
  savedChannel: UpdateChannel;
  onChannel: (value: Choice) => void;
  channelError?: string;
}

/** Settings → Updates: whether to check, which version to install, and what the updater is doing. */
export function UpdatesCard(props: Props) {
  const { state, error, checkForUpdates, onCheckForUpdates, checkItem } = props;
  const last = !state?.supported && !error;
  return (
    <Card title="Updates">
      <Form.Item {...checkItem} style={last ? { marginBottom: 0 } : undefined}>
        <Checkbox checked={checkForUpdates} onChange={(e) => onCheckForUpdates(e.target.checked)}>
          Check GitHub for new versions
        </Checkbox>
      </Form.Item>
      {state?.supported && <VersionChoice {...props} state={state} />}
      {state && !state.supported && <Typography.Text type="secondary">Only installed copies of HorizonMFD update themselves; this one doesn't.</Typography.Text>}
      {error && (
        <Typography.Text type="danger" role="alert">
          {state ? error : `Could not load the updates: ${error}`}
        </Typography.Text>
      )}
    </Card>
  );
}

function VersionChoice({ state, onCheck, onInstall, installing, channel, savedChannel, onChannel, channelError }: Props & { state: UpdateState }) {
  // Never chosen: shows what the updater does then, and stays automatic until one is picked.
  const chosen = channel === "auto" ? state.channel : channel;
  const saved = savedChannel === "auto" ? state.channel : savedChannel;
  const unsaved = chosen !== saved;
  const checked = state.checkedAt !== null;
  const noneNewer = checked && !state.prereleaseIsNewer;
  const busy = state.phase !== "idle";
  const { ready } = state;

  return (
    <>
      <Form.Item label={SETTING_LABELS.updateChannel} validateStatus={channelError ? "error" : undefined} help={channelError}>
        <Radio.Group value={chosen} onChange={(e) => onChannel(e.target.value as Choice)}>
          <Flex vertical gap={8}>
            <Radio value="release">
              Latest release
              {checked && <Version>{state.latestRelease ?? "none yet"}</Version>}
            </Radio>
            <Radio value="prerelease" disabled={noneNewer && chosen !== "prerelease" && saved !== "prerelease"}>
              Latest pre-release
              <Version>{noneNewer ? noneNewerText(state) : `${checked ? `${state.latestPrerelease} · ` : ""}newer, but less tested`}</Version>
            </Radio>
          </Flex>
        </Radio.Group>
      </Form.Item>
      {chosen === "release" && state.releaseIsOlder && (
        <Typography.Paragraph type="secondary">
          This goes back from {state.installed} to {state.latestRelease}. HorizonMFD makes a backup of your layouts and settings first, because the older version may not
          understand everything this one saved.
        </Typography.Paragraph>
      )}
      <Flex wrap align="center" justify="space-between" gap={12}>
        <Typography.Text type="secondary" role="status">
          Installed: {state.installed} · {unsaved ? "save to use the other version" : statusText(state)}
        </Typography.Text>
        {ready && !unsaved && !busy ? (
          <Button type="primary" onClick={onInstall} loading={installing}>
            {/* The tray menu says the same (TrayMenu.cs). */}
            Restart to {ready.older ? "go back" : "update"} to {ready.version}
          </Button>
        ) : (
          <Button onClick={onCheck} loading={busy} disabled={unsaved}>
            Check now
          </Button>
        )}
      </Flex>
    </>
  );
}

function noneNewerText(state: UpdateState): string {
  return state.latestRelease ? `none newer than ${state.latestRelease}` : "none yet";
}

function statusText(state: UpdateState): string {
  if (state.phase === "checking") return "checking for updates…";
  if (state.phase === "downloading") return `downloading ${state.downloading}…`;
  if (state.error) return `the last check failed: ${state.error}`;
  if (state.ready) return `${state.ready.version} is downloaded`;
  if (!state.checkedAt) return "not checked yet";
  if (state.channel === "release" && !state.latestRelease) return "no release to install yet";
  return `up to date (checked ${new Date(state.checkedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})`;
}
