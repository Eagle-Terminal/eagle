import type { Project } from './scripts.ts';

export type LegendItem = {
  id: string;
  color: string;
  name: string;
  description: string;
  shape?: 'line' | 'bar';
};

export type PublishDraft = {
  name: string;
  section: Project['section'];
  tags: string[];
  protected: boolean;
  description: string;
  instructions: string;
  legendTitle: string;
  legend: LegendItem[];
  notes: string;
  sections: { id: string; title: string; body: string }[];
};

export function newPublishDraft(file: Project): PublishDraft {
  return {
    name: file.name, section: file.section, tags: [], protected: false,
    description: file.type + ' · ' + file.name, instructions: '', notes: '', sections: [], legend: [],
    legendTitle: file.type === 'Metric' ? 'How to read the metric' : 'How to read the chart',
  };
}
