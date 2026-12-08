import { AiLayerBar } from './components/AiLayerBar';
import { useEffect, useState } from 'react';
import { useApp, reportError, activeTab } from './store/app';
import { api } from './lib/api';
import { bridge } from './lib/platform';
import { installShortcuts } from './shortcuts';
import * as cmd from './commands';
import { autosaveTab, listRecovery, loadProjectText, clearRecovery, openLocalPath } from './lib/project';
import { TopToolbar } from './components/TopToolbar';
import { ServerOutdatedBanner } from './components/ServerOutdatedBanner';
import { TabBar } from './components/TabBar';
import { LeftToolbar } from './components/LeftToolbar';
import { CanvasView } from './components/CanvasView';
import { RightPanel } from './components/RightPanel';
import { StatusBar } from './components/StatusBar';
import { IdPhotoDialog } from './dialogs/IdPhotoDialog';
import { UpscaleDialog } from './dialogs/UpscaleDialog';
import { TextReplaceDialog } from './dialogs/TextReplaceDialog';
import { VectorizeDialog } from './dialogs/VectorizeDialog';
import { ImpositionDialog } from './dialogs/ImpositionDialog';
import { BatchDialog } from './dialogs/BatchDialog';
import { StampDialog } from './dialogs/StampDialog';
import { DieCutDialog } from './dialogs/DieCutDialog';
import { RestoreDialog } from './dialogs/RestoreDialog';
import { ImageHubDialog } from './dialogs/ImageHubDialog';
import { AiSignDialog } from './dialogs/AiSignDialog';
import { PortraitDialog } from './dialogs/PortraitDialog';
import { MenuDialog } from './dialogs/MenuDialog';
import { PromptLibraryDialog } from './components/PromptLibrary';
import { PhotoLab } from './photolab/PhotoLab';
import { assets } from './lib/assets';
import { LibraryDialog } from './dialogs/LibraryDialog';
import { NewDocumentDialog } from './dialogs/NewDocumentDialog';
import { ExportDialog } from './dialogs/ExportDialog';
import { TemplatesDialog } from './dialogs/TemplatesDialog';
import { ProjectsDialog } from './dialogs/ProjectsDialog';
import { LoginDialog, SettingsDialog, UsersDialog } from './dialogs/AccountDialogs';
import { AiSettingsDialog } from './dialogs/AiSettingsDialog';
import { SaveTemplateDialog, ShortcutsDialog, AboutDialog } from './dialogs/MiscDialogs';
import { fonts } from './editor/fonts';
import { StudioSidebar, ModuleGrid, useStudioModules } from './components/StudioHome';
import type { ModuleGroup } from '@natta/shared';

const AUTOSAVE_MS = 60_000;

function Toasts() {
  const { toasts, dismissToast } = useApp();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} onClick={() => dismissToast(t.id)}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

/** หน้าแรก: ลากภาพมาวาง → เปิด "ทำอะไรกับภาพนี้" พร้อมภาพนั้น */
function HubDrop() {
  const [over, setOver] = useState(false);
  const open = async (f?: File) => {
    if (!f) return useApp.getState().openDialog('imageHub');
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return reportError(new Error('รองรับเฉพาะไฟล์ JPG, PNG, WebP'));
    if (f.size > 20 * 1024 * 1024) return reportError(new Error('ไฟล์ใหญ่เกิน 20 MB'));
    try {
      const a = await assets.addLocal(f, f.name);
      useApp.getState().openDialog('imageHub', { assetId: a.id });
    } catch (e) {
      reportError(e, 'เปิดรูปไม่สำเร็จ');
    }
  };
  return (
    <button
      className={`hub-banner${over ? ' over' : ''}`}
      onClick={() => void open()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void open(e.dataTransfer.files[0]);
      }}
    >
      <span className="hub-up small">⇪</span>
      <span>
        <b>เริ่มจากภาพ — ลากภาพมาวางที่นี่ หรือคลิกเลือกไฟล์</b>
        <span className="muted small">ขยายงานป้าย/ภาพถ่าย · รีทัชภาพเก่า · แก้ข้อความในภาพ · ตัดฉากหลัง · แปลงเวกเตอร์ · รูปติดบัตร · สติกเกอร์ไดคัท</span>
      </span>
    </button>
  );
}

function Welcome() {
  const s = useApp();
  const modules = useStudioModules();
  const [group, setGroup] = useState<ModuleGroup | 'all'>('all');
  const [recovery, setRecovery] = useState<Awaited<ReturnType<typeof listRecovery>>>([]);
  useEffect(() => {
    listRecovery()
      .then(setRecovery)
      .catch(() => setRecovery([]));
  }, []);
  return (
    <div className="studio-home">
      <StudioSidebar group={group} onGroup={setGroup} modules={modules} />
      <div className="welcome">
        <div className="welcome-card">
          <div className="logo-mark big">N</div>
          <h1>NATTA AI DESIGN STUDIO</h1>
          <p className="muted">ออกแบบงานพิมพ์ ป้ายไวนิล และสื่อสิ่งพิมพ์ — นัฐภรณ์ · NATTA GROUP</p>
          <div className="welcome-actions">
            <button className="big-btn primary" onClick={() => s.openDialog('new')}>
              <span>＋</span>สร้างงานใหม่
            </button>
            <button className="big-btn" onClick={() => s.openDialog('templates')}>
              <span>▦</span>เริ่มจากเทมเพลต
            </button>
            <button className="big-btn" onClick={() => void cmd.openFile()}>
              <span>📂</span>เปิดไฟล์งาน (.natta)
            </button>
            <button
              className="big-btn"
              onClick={() =>
                s.openDialog(api.loggedIn ? 'projects' : 'login', {
                  then: 'projects',
                })
              }
            >
              <span>☁</span>งานบนเซิร์ฟเวอร์
            </button>
          </div>
          <HubDrop />
          {recovery.length > 0 && (
            <div className="recovery">
              <h3>งานที่ยังไม่ได้บันทึก (กู้คืนได้)</h3>
              {recovery.map((r) => (
                <div className="row" key={r.key}>
                  <span>
                    {r.name} — {new Date(r.savedAt).toLocaleString('th-TH')}
                  </span>
                  <span className="spacer" />
                  <button
                    className="btn small primary"
                    onClick={async () => {
                      try {
                        const { doc, meta } = await loadProjectText(r.text);
                        const tab = s.openTab(doc, {
                          meta,
                          filePath: r.filePath,
                        });
                        tab.controller.dirty = true;
                        await clearRecovery(r.key);
                        setRecovery(recovery.filter((x) => x.key !== r.key));
                      } catch (e) {
                        reportError(e, 'กู้คืนไม่สำเร็จ');
                      }
                    }}
                  >
                    กู้คืน
                  </button>
                  <button
                    className="btn small"
                    onClick={async () => {
                      await clearRecovery(r.key);
                      setRecovery(recovery.filter((x) => x.key !== r.key));
                    }}
                  >
                    ทิ้ง
                  </button>
                </div>
              ))}
            </div>
          )}
          <ModuleGrid group={group} modules={modules} />
        </div>
      </div>
    </div>
  );
}

export function App() {
  const s = useApp();

  // เข้าสู่ระบบอัตโนมัติด้วย token เดิม
  useEffect(() => {
    api.onUnauthorized = () => {
      useApp.getState().setUser(null);
      useApp.getState().toast('warning', 'หมดเวลาเข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่');
    };
    if (api.token)
      api
        .me()
        .then((r) => s.setUser(r.user))
        .catch(() => undefined);
    void fonts.ensure('Sarabun', 400);
    void fonts.ensure('Sarabun', 600);
    return installShortcuts();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // เมนูของ Electron
  useEffect(() => {
    if (!bridge) return;
    const offMenu = bridge.onMenu((a) => {
      const ed = activeTab()?.controller;
      const map: Record<string, () => void> = {
        new: () => cmd.newDocument(),
        open: () => void cmd.openFile(),
        save: () => void cmd.save(),
        saveAs: () => void cmd.save(true),
        saveCloud: () => void cmd.saveToCloud(),
        saveTemplate: () => useApp.getState().openDialog('saveTemplate'),
        export: () => cmd.exportDialog(),
        templates: () => useApp.getState().openDialog('templates'),
        imageHub: () => useApp.getState().openDialog('imageHub'),
        aiSign: () => useApp.getState().openDialog('aiSign'),
        imposition: () => useApp.getState().openDialog('imposition'),
        batch: () => useApp.getState().openDialog('batch'),
        stamp: () => useApp.getState().openDialog('stamp'),
        library: () => useApp.getState().openDialog('library'),
        projects: () =>
          useApp.getState().openDialog(api.loggedIn ? 'projects' : 'login', {
            then: 'projects',
          }),
        undo: () => void ed?.undo(),
        redo: () => void ed?.redo(),
        duplicate: () => void ed?.duplicate(),
        delete: () => ed?.deleteSelected(),
        selectAll: () => ed?.selectAll(),
        group: () => ed?.group(),
        ungroup: () => ed?.ungroup(),
        fixThai: () => useApp.getState().toast('info', `แก้ไข ${ed?.fixThaiOrder() ?? 0} ข้อความ`),
        zoomIn: () => ed?.zoomIn(),
        zoomOut: () => ed?.zoomOut(),
        fit: () => ed?.fit(),
        actual: () => ed?.setZoomPercent(100),
        grid: () => ed?.setView({ showGrid: !ed.showGrid }),
        guides: () => ed?.setView({ showGuides: !ed.showGuides }),
        snap: () => ed?.setView({ snapEnabled: !ed.snapEnabled }),
        bleed: () => ed?.setView({ showBleed: !ed.showBleed }),
        shortcuts: () => useApp.getState().openDialog('shortcuts'),
        settings: () => useApp.getState().openDialog('settings'),
        about: () => useApp.getState().openDialog('about'),
      };
      map[a]?.();
    });
    const offOpen = bridge.onOpenFile((p) => void openLocalPath(p).catch((e) => reportError(e, 'เปิดไฟล์ไม่สำเร็จ')));
    return () => {
      offMenu();
      offOpen();
    };
  }, []);

  // บันทึกอัตโนมัติ
  useEffect(() => {
    const t = setInterval(async () => {
      for (const tab of useApp.getState().tabs) {
        try {
          await autosaveTab(tab);
        } catch (e) {
          console.warn('autosave', e);
          if ((e as { status?: number }).status === 409)
            useApp.getState().toast('warning', `งาน ${tab.meta.jobNo} ถูกแก้ไขจากเครื่องอื่น — บันทึกอัตโนมัติหยุดไว้ กรุณาบันทึกเป็นไฟล์`);
        }
      }
    }, AUTOSAVE_MS);
    return () => clearInterval(t);
  }, []);

  // เตือนก่อนปิดเมื่อยังไม่ได้บันทึก
  const dirty = s.tabs.some((t) => t.controller.dirty);
  useEffect(() => {
    bridge?.setDirty(dirty);
    const h = (e: BeforeUnloadEvent) => {
      if (useApp.getState().tabs.some((t) => t.controller.dirty)) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  return (
    <div className="app">
      <TopToolbar />
      <ServerOutdatedBanner />
      {s.tabs.length > 0 && <TabBar />}
      <div className="workspace">
        {s.tabs.length > 0 && <LeftToolbar />}
        <main className="center">
          {s.tabs.length === 0 && <Welcome />}
          {s.tabs.map((t) => (
            <CanvasView key={t.id} tab={t} active={t.id === s.activeId} />
          ))}
          {s.tabs.length > 0 && <AiLayerBar />}
        </main>
        {s.tabs.length > 0 && <RightPanel />}
      </div>
      <StatusBar />
      {s.photoLab && <PhotoLab />}
      {s.dialog === 'new' && <NewDocumentDialog />}
      {s.dialog === 'export' && <ExportDialog />}
      {s.dialog === 'templates' && <TemplatesDialog />}
      {s.dialog === 'projects' && <ProjectsDialog />}
      {s.dialog === 'login' && <LoginDialog />}
      {s.dialog === 'settings' && <SettingsDialog />}
      {s.dialog === 'users' && <UsersDialog />}
      {s.dialog === 'aiSettings' && <AiSettingsDialog />}
      {s.dialog === 'saveTemplate' && <SaveTemplateDialog />}
      {s.dialog === 'shortcuts' && <ShortcutsDialog />}
      {s.dialog === 'about' && <AboutDialog />}
      {s.dialog === 'idPhoto' && <IdPhotoDialog />}
      {s.dialog === 'upscale' && <UpscaleDialog />}
      {s.dialog === 'textReplace' && <TextReplaceDialog />}
      {s.dialog === 'vectorize' && <VectorizeDialog />}
      {s.dialog === 'imposition' && <ImpositionDialog />}
      {s.dialog === 'batch' && <BatchDialog />}
      {s.dialog === 'stamp' && <StampDialog />}
      {s.dialog === 'diecut' && <DieCutDialog />}
      {s.dialog === 'restore' && <RestoreDialog />}
      {s.dialog === 'imageHub' && <ImageHubDialog />}
      {s.dialog === 'aiSign' && <AiSignDialog />}
      {s.dialog === 'portrait' && <PortraitDialog />}
      {s.dialog === 'menu' && <MenuDialog />}
      {s.dialog === 'prompts' && <PromptLibraryDialog />}
      {s.dialog === 'library' && <LibraryDialog />}
      {s.busy && !s.progress && <div className="busy-overlay" />}
      <Toasts />
    </div>
  );
}
