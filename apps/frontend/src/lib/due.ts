/** Due dates are calendar days written YYYY-MM-DD, compared with the reader's own calendar. */

export const dayOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export const inDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return dayOf(date);
};

export const isOverdue = (dueDate: string | null | undefined) => Boolean(dueDate) && dueDate! < inDays(0);

export const dueLabel = (dueDate: string) => {
  if (dueDate === inDays(0)) return 'today';
  if (dueDate === inDays(1)) return 'tomorrow';
  const [year, month, day] = dueDate.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en', {
    month: 'short',
    day: 'numeric',
    year: year === new Date().getFullYear() ? undefined : 'numeric',
  });
};
