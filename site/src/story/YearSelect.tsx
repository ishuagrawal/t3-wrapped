import { useGT } from "@t3-wrapped/text";

import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../t3code/components/ui/select";

/** The cover's year picker. */
export default function YearSelect({
  year,
  years,
  onYearChange,
  rises,
}: {
  readonly year: number;
  readonly years: readonly number[];
  readonly onYearChange: (year: number) => void;
  readonly rises: boolean;
}) {
  const gt = useGT();
  return (
    <Select value={year} onValueChange={(next) => next !== null && onYearChange(next)}>
      <SelectTrigger
        aria-label={gt`Wrapped year`}
        variant="ghost"
        size="compact"
        data-wrapped-in={rises ? "" : undefined}
      >
        <span className="font-mono text-xs tabular-nums">
          <SelectValue />
        </span>
      </SelectTrigger>
      <SelectPopup>
        {years.map((value) => (
          <SelectItem key={value} value={value}>
            {value}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}
