import styled from "@emotion/styled";
import { useEffect, useRef } from "react";
import { ActionButton } from "./CheckRow";

const Dialog = styled.dialog`
  max-width: 440px;
  padding: 20px;
  border: 1px solid #3a434f;
  border-radius: 10px;
  background: #161b22;
  color: #d7dde4;

  &::backdrop {
    background: rgba(0, 0, 0, 0.6);
  }
`;

const Title = styled.h2`
  margin: 0 0 8px;
  font-size: 16px;
`;

const Message = styled.p`
  margin: 0 0 18px;
  color: #9aa5b1;
  line-height: 1.45;
`;

const Buttons = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
`;

const CancelButton = styled.button`
  padding: 6px 14px;
  border-radius: 6px;
  border: 1px solid #3a434f;
  background: #21262d;
  color: inherit;
  font: inherit;
  cursor: pointer;

  &:hover {
    border-color: #6e7681;
  }
`;

interface Props {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** A modal that is open while mounted. Escape and the backdrop's Cancel both call onCancel. */
export function ConfirmDialog({ title, message, confirmLabel, danger, onConfirm, onCancel }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <Dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      <Title>{title}</Title>
      <Message>{message}</Message>
      <Buttons>
        <CancelButton type="button" onClick={onCancel}>
          Cancel
        </CancelButton>
        <ActionButton type="button" danger={danger} onClick={onConfirm} autoFocus>
          {confirmLabel}
        </ActionButton>
      </Buttons>
    </Dialog>
  );
}
