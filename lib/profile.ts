import { z } from "zod";
const day = z.iso.date(),
  count = z.number().int().min(0),
  text = z.string().max(300);
const focus = z.object({
  title: text,
  start: count,
  offset: count,
  paused: count,
  minutes: count.max(1440),
  taskId: z.uuid().nullish(),
});
const habit = z.object({
  name: text.min(1),
  unit: z.enum(["раз", "мин", "шт"]),
  goal: count.positive(),
  weekly: count.optional(),
  start: day,
  days: z.string().regex(/^[1-7, ]{1,20}$/),
  skip: z.array(day),
  entries: z.record(day, count),
  paused: z.boolean().optional(),
  pauseStart: day.nullish(),
  pauses: z.array(z.tuple([day, day])).optional(),
  remind: z.union([z.iso.time({ precision: -1 }), z.literal("")]).optional(),
});
export const profileFields = z
  .object({
    model: text,
    zone: text.min(1),
    accent: z.string().regex(/^#[a-f0-9]{6}$/i),
    theme: z.enum(["Системная", "Светлая", "Тёмная"]),
    pin: text,
    sidebar: z.array(text).max(18),
    lists: z.array(text.min(1).max(80)),
    filters: z.array(z.string().max(1000)),
    memory: z.boolean(),
    private: z.boolean(),
    preferences: z.array(z.object({ text: z.string().max(2000), date: day, source: text.optional() })),
    focus: focus.nullable(),
    sessions: z.array(focus.extend({ day, elapsed: count })),
    habits: z.array(habit),
    quiet: z.string().regex(/^(?:(?:[01]?\d|2[0-3])-(?:[01]?\d|2[0-4]))?$/),
    brief: z
      .strictObject({
        morning: z.boolean(),
        load: z.boolean(),
        evening: z.boolean(),
        weekly: z.boolean(),
        limit: count.max(4),
      })
      .partial(),
  })
  .partial();
