export function Background() {
  return (
    <div className="background" aria-hidden="true">
      <div className="background__theme background__theme--ocean">
        <div className="background__depth background__depth--ocean" />
        <div className="background__current background__current--one" />
        <div className="background__current background__current--two" />
        <div className="background__current background__current--three" />
        <div className="background__current background__current--four" />
        <div className="background__current background__current--five" />
        <div className="background__surface" />
        <div className="background__caustics" />
      </div>

      <div className="background__theme background__theme--sun">
        <div className="background__depth background__depth--sun" />
        <div className="background__blob background__blob--one" />
        <div className="background__blob background__blob--two" />
        <div className="background__blob background__blob--three" />
      </div>

      <div className="background__theme background__theme--moon">
        <div className="background__depth background__depth--moon" />
        <div className="background__blob background__blob--moon-one" />
        <div className="background__blob background__blob--moon-two" />
        <div className="background__blob background__blob--moon-three" />
      </div>

      <div className="background__grain" />
    </div>
  );
}
