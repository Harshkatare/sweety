import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Alert } from "../../components/ui/Alert";
import { Button } from "../../components/ui/Button";
import { SelectField, TextField } from "../../components/ui/FormFields";
import { ModalDialog } from "../../components/ui/ModalDialog";
import { getTodayIST } from "../../lib/date/ist";
import {
  applyFormSubmissionError,
  type FormErrorBanner,
} from "../../lib/forms/submissionError";
import {
  useCreateReadingMutation,
  useReadingDetailQuery,
  useUpdateReadingMutation,
} from "./readings.hooks";
import {
  readingFormSchema,
  type ReadingFormValues,
} from "./readings.schemas";
import {
  GLUCOSE_MAX_VALUE,
  GLUCOSE_MIN_VALUE,
  READING_SLOTS,
  type Reading,
  type ReadingSlot,
} from "./readings.types";

export interface ReadingFormDialogProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onSaved?: () => void;
  readonly userId: string;
  readonly defaultDate: string;
  readonly defaultSlot?: ReadingSlot;
  readonly reading?: Reading;
}

export function ReadingFormDialog({
  isOpen,
  onClose,
  onSaved,
  userId,
  defaultDate,
  defaultSlot = READING_SLOTS[0],
  reading,
}: ReadingFormDialogProps) {
  const isEditing = reading !== undefined;
  const todayIst = getTodayIST();
  const createMutation = useCreateReadingMutation(userId);
  const updateMutation = useUpdateReadingMutation(userId);
  const detailQuery = useReadingDetailQuery(
    userId,
    isOpen && reading ? reading.id : undefined,
    reading
  );
  const [formError, setFormError] = useState<FormErrorBanner | null>(null);

  const activeReading = detailQuery.data ?? reading;

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ReadingFormValues>({
    resolver: zodResolver(readingFormSchema),
    defaultValues: {
      date: activeReading?.date ?? defaultDate,
      slot: activeReading?.slot ?? defaultSlot,
      glucoseValue:
        activeReading !== undefined ? String(activeReading.glucoseValue) : "",
    },
  });

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setFormError(null);
    reset({
      date: activeReading?.date ?? defaultDate,
      slot: activeReading?.slot ?? defaultSlot,
      glucoseValue:
        activeReading !== undefined ? String(activeReading.glucoseValue) : "",
    });
  }, [isOpen, activeReading?.id, defaultDate, defaultSlot, reset]);

  const isPending =
    isSubmitting || createMutation.isPending || updateMutation.isPending;

  const onSubmit = handleSubmit(async (values) => {
    if (isPending) {
      return;
    }

    setFormError(null);
    const payload = {
      date: values.date,
      slot: values.slot as ReadingSlot,
      glucoseValue: Number(values.glucoseValue),
    };

    try {
      if (reading) {
        await updateMutation.mutateAsync({
          id: reading.id,
          input: payload,
        });
      } else {
        await createMutation.mutateAsync(payload);
      }
      onSaved?.();
      onClose();
    } catch (error) {
      const banner = applyFormSubmissionError(error, setError, [
        "date",
        "slot",
        "glucoseValue",
      ]);
      if (banner) {
        setFormError(banner);
      }
    }
  });

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      isBusy={isPending}
      title={isEditing ? "Edit reading" : "Add reading"}
      description={
        isEditing
          ? "Update the date, measurement slot, or glucose value."
          : "Record a blood glucose measurement in mg/dL."
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {formError ? (
          <Alert
            message={formError.message}
            code={formError.code}
            requestId={formError.requestId}
          />
        ) : null}

        <TextField
          label="Date"
          type="date"
          max={todayIst}
          error={errors.date?.message}
          {...register("date")}
        />

        <SelectField
          label="Reading slot"
          error={errors.slot?.message}
          {...register("slot")}
        >
          {READING_SLOTS.map((slot) => (
            <option key={slot} value={slot}>
              {slot}
            </option>
          ))}
        </SelectField>

        <TextField
          label="Glucose value (mg/dL)"
          type="text"
          inputMode="numeric"
          placeholder={`${GLUCOSE_MIN_VALUE}–${GLUCOSE_MAX_VALUE}`}
          hint={`Whole number between ${GLUCOSE_MIN_VALUE} and ${GLUCOSE_MAX_VALUE} mg/dL.`}
          error={errors.glucoseValue?.message}
          {...register("glucoseValue")}
        />

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2">
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={isPending}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            isLoading={isPending}
            loadingText={isEditing ? "Saving..." : "Adding..."}
          >
            {isEditing ? "Save changes" : "Save reading"}
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}
