export interface RepoSignals {
  stars: number;
  forks: number;
  openIssues: number;
  hasReadme: boolean;
  hasLicense: boolean;
  daysSinceLastPush: number;
  contributors: number;
  /** Average commits per week over the last 12 weeks, or null if GitHub has no data yet. */
  weeklyCommits: number | null;
}

export type Grade = 'A' | 'B' | 'C' | 'D' | 'F';

export interface Insight {
  tone: 'good' | 'warn' | 'bad';
  text: string;
}

export interface HealthScore {
  overall: number;
  grade: Grade;
  /** Each part is out of 25. */
  breakdown: { popularity: number; maintenance: number; community: number; documentation: number };
  insights: Insight[];
}

// Logarithmic, because 10,000 stars is not 100 times healthier than 100 stars.
const logScore = (value: number, weight: number, max: number) =>
  Math.min(max, Math.log10(value + 1) * weight);

const maintenance = (s: RepoSignals) => {
  const days = s.daysSinceLastPush;
  const recency = days > 180 ? 0 : days > 90 ? 3 : days > 30 ? 6 : days > 7 ? 8 : 10;
  // Judge the issue backlog relative to how many people use the project.
  const backlog = s.openIssues / Math.max(s.stars, 50);
  const issues = backlog > 0.4 ? 2 : backlog > 0.2 ? 4 : backlog > 0.08 ? 6 : 8;
  const frequency = Math.min(7, (s.weeklyCommits ?? 0) / 2);
  return recency + issues + frequency;
};

const grade = (score: number): Grade =>
  score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 55 ? 'C' : score >= 40 ? 'D' : 'F';

const insightsFor = (s: RepoSignals): Insight[] => {
  const insights: Insight[] = [];
  const add = (tone: Insight['tone'], text: string) => insights.push({ tone, text });

  if (s.daysSinceLastPush > 180) add('bad', 'No pushes in over six months. It may be abandoned.');
  else if (s.daysSinceLastPush <= 7) add('good', 'Actively developed: pushed within the last week.');
  else if (s.daysSinceLastPush > 30) add('warn', 'No pushes in the last month.');

  if (s.contributors === 1) add('warn', 'A single contributor, so knowledge is concentrated.');
  else if (s.contributors > 20) add('good', 'A broad contributor base.');

  if (!s.hasReadme) add('bad', 'There is no README.');
  if (!s.hasLicense) add('bad', 'There is no licence, so others cannot legally reuse the code.');
  if (s.openIssues / Math.max(s.stars, 50) > 0.2) {
    add('warn', 'The open issue backlog is large relative to the project’s audience.');
  }
  if (s.stars > 1000) add('good', 'Strong community interest.');

  return insights;
};

export const scoreRepository = (signals: RepoSignals): HealthScore => {
  const breakdown = {
    popularity: logScore(signals.stars, 4, 15) + logScore(signals.forks, 3, 10),
    maintenance: maintenance(signals),
    community: logScore(signals.contributors, 7, 15) + logScore(signals.forks, 3, 10),
    documentation: (signals.hasReadme ? 15 : 0) + (signals.hasLicense ? 10 : 0),
  };
  const overall = Math.round(Object.values(breakdown).reduce((a, b) => a + b, 0));

  return {
    overall,
    grade: grade(overall),
    breakdown: {
      popularity: Math.round(breakdown.popularity),
      maintenance: Math.round(breakdown.maintenance),
      community: Math.round(breakdown.community),
      documentation: Math.round(breakdown.documentation),
    },
    insights: insightsFor(signals),
  };
};
