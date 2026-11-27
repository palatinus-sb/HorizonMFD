import { EditOutlined } from "@ant-design/icons";
import { App, Card, Empty, Flex, List, Spin, Typography } from "antd";
import { Link } from "react-router";
import { useHub } from "../hub/HubProvider";
import { useScreenReport } from "../hub/useScreenReport";
import { AppShell, Intro } from "../ui/AppShell";
import { LinkButton } from "../ui/LinkButton";
import { LinkRow, RowLink } from "../ui/LinkRow";
import { useNotice } from "../ui/notices";
import { useClientKind } from "../ui/useClientKind";
import { useDocumentTitle } from "../useDocumentTitle";
import { useLayouts } from "./useLayouts";

/** The layouts on the PC, to pick one to view. */
export function LayoutsPage() {
  useDocumentTitle("SC Data Tunnel – Layouts");
  useScreenReport();
  const { state } = useHub();
  const { layouts, error } = useLayouts();
  const local = useClientKind() === "local";
  const { notification } = App.useApp();
  useNotice(
    notification,
    "layouts-unpaired",
    state === "unpaired"
      ? {
          tone: "warning",
          title: "This device is not paired with the PC.",
          actions: (
            <LinkButton type="primary" to="/pair">
              Pair it
            </LinkButton>
          ),
        }
      : null,
  );
  useNotice(notification, "layouts-error", error ? { tone: "warning", title: `Can't load the layouts (${error}).` } : null);

  return (
    <AppShell title="Layouts" extra={local && <LinkButton to="/edit">Edit layouts</LinkButton>}>
      <Intro>
        Pick a layout to use on this device. Layouts are stored on the PC, in{" "}
        <Typography.Text code>%APPDATA%\sc-data-tunnel\layouts</Typography.Text>; changes to them show up here straight away.
      </Intro>
      <Flex vertical gap={16}>
        <Card>
          {layouts === null ? (
            <Spin />
          ) : layouts.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                local ? (
                  <>
                    No layouts yet. Create one in the <Link to="/edit">editor</Link>, or for a device on the <Link to="/devices">devices page</Link>.
                  </>
                ) : (
                  "No layouts yet. Create one on the PC."
                )
              }
            />
          ) : (
            <List
              dataSource={layouts}
              rowKey="id"
              renderItem={(l) => (
                <LinkRow
                  actions={[
                    local && (
                      <LinkButton key="edit" icon={<EditOutlined />} to={`/edit/${encodeURIComponent(l.id)}`} aria-label={`Edit ${l.name}`}>
                        Edit
                      </LinkButton>
                    ),
                  ].filter(Boolean)}
                >
                  <RowLink className="row-link" to={`/view/${encodeURIComponent(l.id)}`}>
                    {l.name}
                  </RowLink>
                  <Typography.Text type="secondary">
                    {l.pages} page{l.pages === 1 ? "" : "s"}
                  </Typography.Text>
                </LinkRow>
              )}
            />
          )}
        </Card>
      </Flex>
    </AppShell>
  );
}
