import { useEffect, useState } from "react";
import { Alert } from "../../components/ui/Alert";
import { Button } from "../../components/ui/Button";
import { ModalDialog } from "../../components/ui/ModalDialog";
import { isApiError, isNetworkError } from "../../lib/api/errors";
import { formatCalendarDate } from "../../lib/date/ist";
import { useDeleteReadingMutation } from "./readings.hooks";
import type { Reading } from "./readings.types";

export interface DeleteReadingDialogProps {
  readonly reading: Reading | null;
  readonly userId: string;
  readonly onClose: () => void;
  readonly onDeleted?: () => void;
}

export function DeleteReadingDialog({
  reading,
  userId,
  onClose,
  onDeleted,
}: DeleteReadingDialogProps) {
  const deleteMutation = useDeleteReadingMutation(userId);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setErrorMessage(null);
  }, [reading?.id]);

  async function handleConfirmDelete() {
    if (!reading || deleteMutation.isPending) {
      return;
    }

    setErrorMessage(null);
    try {
      await deleteMutation.mutateAsync(reading.id);
      onDeleted?.();
      onClose();
    } catch (error) {
      if (isNetworkError(error) || isApiError(error)) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("Unable to delete this reading. Please try again.");
      }
    }
  }

  return (
    <ModalDialog
      isOpen={reading !== null}
      onClose={onClose}
      isBusy={deleteMutation.isPending}
      title="Delete reading"
      description="This permanently removes the reading from your history and reports."
    >
      {reading ? (
        <div className="space-y-4">
          {errorMessage ? <Alert message={errorMessage} /> : null}

          <div className="rounded-2xl border border-border bg-canvas px-4 py-3 text-sm space-y-1">
            <p className="font-semibold text-ink">
              {formatCalendarDate(reading.date, "medium")} · {reading.slot}
            </p>
            <p className="text-ink-muted tabular-nums">
              {reading.glucoseValue} mg/dL
            </p>
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-1">
            <Button
              variant="secondary"
              onClick={onClose}
              disabled={deleteMutation.isPending}
            >
              Cancel
            </Button>
            <button
              type="button"
              onClick={handleConfirmDelete}
              disabled={deleteMutation.isPending}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-danger px-5 text-sm font-medium text-white hover:bg-[#912018] disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete reading"}
            </button>
          </div>
        </div>
      ) : null}
    </ModalDialog>
  );
}
