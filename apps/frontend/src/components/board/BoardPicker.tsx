import type { Board } from '@/lib/types';
import { inputClass } from '@/components/ui';

export function BoardPicker({
  boards,
  value,
  onChange,
}: {
  boards?: Board[];
  value: string | null;
  onChange: (id: string) => void;
}) {
  return (
    <select
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      aria-label="Board"
      className={`${inputClass} h-8 !w-auto max-w-52 text-[0.8125rem]`}
    >
      {boards?.map((board) => (
        <option key={board.id} value={board.id}>
          {board.name}
        </option>
      ))}
    </select>
  );
}
