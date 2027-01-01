import React, { useMemo, useState } from 'react';
import { BookOpen, Check } from 'lucide-react';
import { LESSONS } from '../mocks/seedData';
import { usePocketFi } from '../store/PocketFiContext';
import { Lesson } from '../types';
import { Button, Card, Modal, ViewStateGate } from '../components/ui';

export function LearningPage() {
  const { state, dataViewMode, setDataViewMode, toggleLessonComplete } = usePocketFi();
  const [selected, setSelected] = useState<Lesson | null>(null);

  const topics = useMemo(() => {
    const map = new Map<string, Lesson[]>();
    LESSONS.forEach((l) => {
      const list = map.get(l.topic) ?? [];
      list.push(l);
      map.set(l.topic, list);
    });
    return Array.from(map.entries());
  }, []);

  const doneCount = state.completedLessons.length;
  const pct = LESSONS.length > 0 ? Math.round((doneCount / LESSONS.length) * 100) : 0;

  return (
    <div className="space-y-[var(--section-gap,1.5rem)] max-w-5xl">
      <ViewStateGate
        mode={dataViewMode}
        isEmpty={LESSONS.length === 0}
        emptyTitle="No lessons published yet"
        emptyDescription="Reload the academy to browse budgeting, investing, and FIRE planning guides."
        emptyActionLabel="Reload Academy"
        onEmptyAction={() => setDataViewMode('ready')}
        onRetry={() => setDataViewMode('ready')}
      >
        <div className="space-y-[var(--section-gap,1.5rem)]">
          <Card className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold">PocketFi Academy</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Practical personal finance guides tailored for Indian households and FIRE planning.
              </p>
            </div>
            <div className="sm:w-52 space-y-1.5 shrink-0">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-500 dark:text-zinc-400">Progress</span>
                <span className="font-mono tabular-nums font-medium">
                  {doneCount}/{LESSONS.length} · {pct}%
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                <div className="h-full bg-emerald-600 rounded-full" style={{ width: `${pct}%` }} />
              </div>
            </div>
          </Card>

          {topics.map(([topic, items]) => (
            <div key={topic} className="space-y-3">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{topic}</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {items.map((lesson) => {
                  const done = state.completedLessons.includes(lesson.id);
                  return (
                    <Card key={lesson.id} className="p-5 flex flex-col justify-between gap-4 min-w-0">
                      <div className="min-w-0">
                        <div className="text-xs text-zinc-500 dark:text-zinc-400">
                          {lesson.level} · {lesson.readMinutes} min read
                          {done && (
                            <span className="ml-2 text-emerald-700 dark:text-emerald-400 font-medium">
                              · Completed
                            </span>
                          )}
                        </div>
                        <h4 className="mt-1.5 text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {lesson.title}
                        </h4>
                        <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                          {lesson.summary}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                        <Button variant="secondary" size="sm" onClick={() => setSelected(lesson)}>
                          <BookOpen className="h-3.5 w-3.5" />
                          Read Lesson
                        </Button>
                        <button
                          type="button"
                          onClick={() => toggleLessonComplete(lesson.id)}
                          className={`inline-flex items-center gap-1 text-xs font-medium cursor-pointer ${
                            done
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                          {done ? 'Done' : 'Mark complete'}
                        </button>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </ViewStateGate>

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.title ?? 'Lesson'}
        description={selected ? `${selected.topic} · ${selected.level} · ${selected.readMinutes} min read` : ''}
        maxWidth="max-w-2xl"
      >
        {selected && (
          <div className="space-y-4 text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
            {selected.body.map((para, i) => (
              <p key={i}>{para}</p>
            ))}
            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-4 space-y-2">
              <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">Key Takeaways</div>
              <ul className="space-y-1.5 text-xs list-disc pl-4">
                {selected.keyPoints.map((kp) => (
                  <li key={kp}>{kp}</li>
                ))}
              </ul>
            </div>
            {selected.example && (
              <div className="text-xs font-mono bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg p-3">
                Example: {selected.example}
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <Button variant="secondary" onClick={() => toggleLessonComplete(selected.id)}>
                <Check className="h-4 w-4" />
                {state.completedLessons.includes(selected.id) ? 'Mark Incomplete' : 'Mark Complete'}
              </Button>
              <Button onClick={() => setSelected(null)}>Close</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
