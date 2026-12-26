export function Icons() {
  return (
    <svg aria-hidden="true" width="0" height="0" style={{position:"absolute"}}>
      <symbol id="diagonal" viewBox="0 0 24 24"><path d="M5 19 19 5M6 5H19V18"/></symbol>
      <symbol id="right" viewBox="0 0 24 24"><path d="M3 12H21M13 4 21 12 13 20"/></symbol>
      <symbol id="chev" viewBox="0 0 24 24"><path d="m5 9 7 7 7-7"/></symbol>
      <symbol id="calc" viewBox="0 0 24 24"><rect x="4" y="2" width="16" height="20" rx="3"/><path d="M8 7H16M8 12H8.3M8 17H8.3M12 12H12.3M12 17H12.3M16 12V17"/></symbol>
      <symbol id="triangle" viewBox="0 0 20 20"><path d="M4 3.2c0-1.6 1.3-2.2 2.6-1.5l11.2 6.8c1.2.7 1.2 2.3 0 3L6.6 18.3c-1.3.8-2.6.1-2.6-1.4Z"/></symbol>
      <symbol id="cross" viewBox="0 0 24 24"><path d="M5 5 19 19M19 5 5 19"/></symbol>
      <symbol id="menu" viewBox="0 0 24 24"><path d="M3 9H21M3 15H21"/></symbol>
    </svg>
  );
}

export function Icon({ name }: { name: string }) {
  return <svg className="ico" aria-hidden="true"><use href={"#" + name} /></svg>;
}
