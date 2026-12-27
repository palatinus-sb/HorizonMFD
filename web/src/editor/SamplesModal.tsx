import { Alert, Button, List, Modal, Spin } from "antd";
import { useEffect, useState } from "react";
import { settle, type Settled } from "../api";
import type { Layout } from "../layout/types";
import { loadSamples } from "./samples";

interface Props {
  open: boolean;
  busy: boolean;
  onAdd: (sample: Layout) => void;
  onCancel: () => void;
}

/** What a sample has, and the screen it was made for: "3 pages · Landscape, 1180×820". */
function about({ pages, target }: Layout): string {
  const count = `${pages.length} page${pages.length === 1 ? "" : "s"}`;
  return target ? `${count} · ${target.orientation === "portrait" ? "Portrait" : "Landscape"}, ${target.width}×${target.height}` : count;
}

/** "Add a sample": the layouts that come with the app, to add as one's own. */
export function SamplesModal({ open, busy, onAdd, onCancel }: Props) {
  const [samples, setSamples] = useState<Settled<Layout[]> | null>(null);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void settle(loadSamples).then((result) => {
      if (!cancelled) setSamples(result);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  return (
    <Modal open={open} title="Add a sample" footer={null} onCancel={onCancel} width={560} destroyOnHidden>
      {samples === null ? (
        <Spin />
      ) : samples.ok ? (
        <List
          dataSource={samples.value}
          rowKey="id"
          renderItem={(sample) => (
            <List.Item
              actions={[
                <Button key="add" onClick={() => onAdd(sample)} disabled={busy} aria-label={`Add ${sample.name}`}>
                  Add
                </Button>,
              ]}
            >
              <List.Item.Meta title={sample.name} description={about(sample)} />
            </List.Item>
          )}
        />
      ) : (
        <Alert type="error" showIcon title={`Can't load the samples (${samples.error}).`} />
      )}
    </Modal>
  );
}
