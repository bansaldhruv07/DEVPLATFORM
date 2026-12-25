/** A short, readable name for a browser's user-agent string. */
export const device = (userAgent: string): string => {
  const match = (table: Array<[RegExp, string]>) => table.find(([re]) => re.test(userAgent))?.[1];

  // Order matters: Edge and Opera also mention Chrome, and Chrome mentions Safari.
  const browser = match([
    [/Edg\//, 'Edge'],
    [/OPR\//, 'Opera'],
    [/Firefox\//, 'Firefox'],
    [/Chrome\//, 'Chrome'],
    [/Safari\//, 'Safari'],
  ]);
  const system = match([
    [/Windows/, 'Windows'],
    [/Android/, 'Android'],
    [/iPhone|iPad/, 'iOS'],
    [/Mac OS X/, 'macOS'],
    [/Linux/, 'Linux'],
  ]);

  return browser ? `${browser}${system ? ` on ${system}` : ''}` : 'Unknown device';
};
