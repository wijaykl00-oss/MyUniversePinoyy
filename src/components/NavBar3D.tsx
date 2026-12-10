import { Camera, Gamepad2, Home, Images, Mail, Menu, Sparkles, X } from 'lucide-react';
import { useState } from 'react';

export type AppPage = 'home' | 'pap' | 'games' | 'letters' | 'album';

interface NavBar3DProps {
  activePage: AppPage;
  onSelectPage: (page: AppPage) => void;
  /** Hide floating trigger during initial Flower Opening intro before user enters? No, let user access anytime subtly! */
  isCinemaMode: boolean;
}

const NAV_ITEMS: Array<{
  id: AppPage;
  label: string;
  shortLabel: string;
  icon: typeof Home;
}> = [
  { id: 'home', label: 'Home', shortLabel: 'Home', icon: Home },
  { id: 'pap', label: 'PAP Hari Ini', shortLabel: 'PAP', icon: Camera },
  { id: 'games', label: 'Main Bareng', shortLabel: 'Main', icon: Gamepad2 },
  { id: 'letters', label: 'Kotak Surat', shortLabel: 'Surat', icon: Mail },
  { id: 'album', label: 'Album Kenangan', shortLabel: 'Album', icon: Images },
];

export function NavBar3D({ activePage, onSelectPage, isCinemaMode }: NavBar3DProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const handleNav = (page: AppPage) => {
    onSelectPage(page);
    setDrawerOpen(false);
  };

  // On Home (cinematic 3D Flower / Galaxy / Lyricode): compact unobtrusive 3D menu pill at top-right
  if (isCinemaMode) {
    return (
      <div
        className="fixed right-3 sm:right-5 z-40 flex flex-col items-end"
        style={{ top: 'max(0.85rem, env(safe-area-inset-top))' }}
      >
        <button
          type="button"
          onClick={() => setDrawerOpen((o) => !o)}
          aria-label={drawerOpen ? 'Tutup menu navigasi' : 'Buka menu Ruang Kita'}
          className="btn-3d inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-semibold text-[#f5efff] cursor-pointer"
          style={{
            background: 'linear-gradient(145deg, rgba(38, 26, 78, 0.88), rgba(18, 12, 42, 0.94))',
            border: '1px solid rgba(214, 190, 255, 0.34)',
          }}
        >
          {drawerOpen ? (
            <X className="w-4 h-4 text-[#f295d6]" />
          ) : (
            <Menu className="w-4 h-4 text-[#d8c4ff]" />
          )}
          <span className="hidden sm:inline">Ruang Kita</span>
          <Sparkles className="w-3 h-3 text-[#f295d6] sm:hidden" />
        </button>

        {drawerOpen && (
          <nav
            aria-label="Navigasi utama"
            className="glass-3d page-enter-3d mt-2.5 w-52 rounded-3xl p-2 space-y-1"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl text-xs font-medium transition-all cursor-pointer ${
                    isActive
                      ? 'bg-gradient-to-r from-[#8d5cf6]/45 to-[#d86cb0]/35 text-white border border-[#e6b8ff]/40'
                      : 'text-[#dfd5ff] hover:bg-white/10'
                  }`}
                >
                  <Icon className="w-4 h-4 text-[#e698cf]" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        )}
      </div>
    );
  }

  // On feature pages (PAP / Main Bareng / Kotak Surat / Album):
  // - Desktop: sleek floating 3D top pill bar
  // - Mobile: thumb-friendly one-hand bottom 3D navigation dock
  return (
    <>
      {/* Desktop Top Floating 3D Bar */}
      <nav
        aria-label="Navigasi desktop"
        className="hidden sm:flex fixed top-4 left-1/2 -translate-x-1/2 z-40 glass-3d rounded-full p-1.5 items-center gap-1"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium transition-all cursor-pointer ${
                isActive
                  ? 'btn-3d-rose text-white'
                  : 'text-[#d8ccff] hover:text-white hover:bg-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile One-Hand Bottom 3D Dock */}
      <nav
        aria-label="Navigasi mobile"
        className="sm:hidden fixed left-3 right-3 z-40 glass-3d rounded-3xl px-1.5 py-1.5 grid grid-cols-5 gap-1"
        style={{ bottom: 'max(0.6rem, env(safe-area-inset-bottom))' }}
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className={`flex flex-col items-center justify-center py-2 px-1 rounded-2xl text-[10px] font-medium transition-all cursor-pointer ${
                isActive
                  ? 'bg-gradient-to-b from-[#9b5de5]/60 to-[#d86cb0]/45 text-white border border-[#f2c4ff]/40'
                  : 'text-[#cfc2f5]/80 active:bg-white/10'
              }`}
            >
              <Icon className={`w-4 h-4 mb-0.5 ${isActive ? 'text-white' : 'text-[#cbb8ff]'}`} />
              <span className="truncate max-w-full">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
