import type { Language } from "./lib/types.ts";

export interface Dictionary {
  appName: string;
  nav: {
    channels: string;
    drafts: string;
    settings: string;
    queue: string;
    commandHint: string;
  };
  commandPalette: {
    title: string;
    placeholder: string;
    empty: string;
    groupNavigation: string;
    groupStudio: string;
    groupActions: string;
    goHub: string;
    goDrafts: string;
    openQueue: string;
    openSettings: string;
    toggleTheme: string;
    toggleLanguage: string;
    shortcutHint: string;
  };
  aiSelector: {
    buttonPrefix: string;
    tooltip: string;
    title: string;
    subtitle: string;
    installed: string;
    notInstalled: string;
    defaultModel: string;
    modelsLabel: string;
    refresh: string;
    autoLabel: string;
    localLabel: string;
    emptyModels: string;
    searchPlaceholder: string;
    noSearchMatch: string;
    customModelPlaceholder: string;
    applyCustomModel: string;
    saved: string;
  };
  titlebar: {
    themeDark: string;
    themeLight: string;
    minimize: string;
    maximize: string;
    close: string;
  };
  status: {
    connected: string;
    expired: string;
    missing_permissions: string;
    disconnected: string;
    localWorkspace: string;
    loading: string;
    saving: string;
    ready: string;
    draft: string;
    approved: string;
    queued: string;
    running: string;
    completed: string;
    failed: string;
    cancelled: string;
    published: string;
    rendering: string;
  };
  permissions: {
    read: string;
    analytics: string;
    upload: string;
    thumbnails: string;
  };
  format: {
    shorts: string;
    shortsDesc: string;
    long: string;
    longDesc: string;
    montage: string;
    montageDesc: string;
  };
  pace: {
    fast: string;
    balanced: string;
    story: string;
  };
  importMode: {
    copy: string;
    move: string;
    copyHint: string;
    moveHint: string;
  };
  hub: {
    title: string;
    subtitle: string;
    createLocalChannel: string;
    connectYouTube: string;
    oauthSetup: string;
    clientConfigured: string;
    clientMissing: string;
    workspaceLabel: string;
    changeFolder: string;
    subscribers: string;
    videos: string;
    draftsCount: string;
    lastChecked: string;
    checkConnection: string;
    reconnectButton: string;
    expiredHint: string;
    missingPermissionsHint: string;
    disconnectChannel: string;
    deleteChannel: string;
    enterStudio: string;
    emptyTitle: string;
    emptyDesc: string;
    onboardingBadge: string;
    onboardingTitle: string;
    onboardingDesc: string;
    onboardingStep1Title: string;
    onboardingStep1Desc: string;
    onboardingStep2Title: string;
    onboardingStep2Desc: string;
    onboardingStep3Title: string;
    onboardingStep3Desc: string;
    onboardingOAuthBtn: string;
    onboardingLocalBtn: string;
    onboardingFolderBtn: string;
    generalDrafts: string;
    generalDraftsDesc: string;
    localModalTitle: string;
    localModalDesc: string;
    channelNameLabel: string;
    channelNamePlaceholder: string;
    channelHandleLabel: string;
    channelHandlePlaceholder: string;
    createButton: string;
    cancel: string;
    channelCreated: string;
  };
  drafts: {
    backToChannels: string;
    tabs: {
      drafts: string;
      blueprints: string;
      analytics: string;
    };
    filters: {
      all: string;
      drafts: string;
      ready: string;
    };
    dropzoneTitle: string;
    dropzoneSubtitle: string;
    dropzoneHint: string;
    pickVideos: string;
    newDraft: string;
    emptyTitle: string;
    emptyDesc: string;
    clips: string;
    segments: string;
    exports: string;
    openStudio: string;
    deleteDraft: string;
    confirmDeleteDraft: string;
    unassigned: string;
  };
  oauth: {
    title: string;
    description: string;
    step1Pill: string;
    step2Pill: string;
    step3Pill: string;
    step1: string;
    step1Heading: string;
    step1Hint: string;
    openCloudLibrary: string;
    enableApisLabel: string;
    copyApi: string;
    copiedApi: string;
    step2: string;
    step2Heading: string;
    step2Hint: string;
    openCloudCredentials: string;
    step2Bullet1: string;
    step2Bullet2: string;
    step2Bullet3: string;
    step3: string;
    step3Heading: string;
    dropJsonTitle: string;
    dropJsonHint: string;
    uploadJson: string;
    pasteLabel: string;
    pastePlaceholder: string;
    jsonValidBadge: string;
    jsonInvalidBadge: string;
    jsonMissingClientId: string;
    backButton: string;
    nextButton: string;
    saveButton: string;
    saveAndConnectButton: string;
    saving: string;
    cancel: string;
    invalidJson: string;
    saved: string;
    connectWindowOpened: string;
    connectedToast: string;
  };
  dropOverlay: {
    title: string;
    subtitle: string;
    hint: string;
  };
  importProgress: {
    copying: string;
    analyzing: string;
    done: string;
    filesLabel: string;
  };
  analytics: {
    title: string;
    subtitle: string;
    syncButton: string;
    syncing: string;
    syncQueued: string;
    syncComplete: string;
    lastSynced: string;
    neverSynced: string;
    localChannelNotice: string;
    kpiTotalViews: string;
    kpiAvgRetention: string;
    kpiAvgEngagement: string;
    kpiShortsVsLong: string;
    kpiShortsShort: string;
    kpiLongShort: string;
    strategyTitle: string;
    strategyBadge: string;
    optimalDuration: string;
    recommendedPace: string;
    topKeywords: string;
    noKeywords: string;
    insightsTitle: string;
    clipCandidatesTitle: string;
    clipCandidatesEmpty: string;
    startShortCta: string;
    videosTitle: string;
    filterAll: string;
    filterShorts: string;
    filterLongform: string;
    filterUnlistedPrivate: string;
    editVideoButton: string;
    privacyPublic: string;
    privacyUnlisted: string;
    privacyPrivate: string;
    privacyScheduled: string;
    liveEditorTitle: string;
    liveEditorSubtitle: string;
    liveEditorLoading: string;
    liveEditorApproval: string;
    liveEditorSaveButton: string;
    liveEditorSaving: string;
    liveEditorSaved: string;
    liveEditorAiAll: string;
    liveEditorAiTitles: string;
    liveEditorAiDesc: string;
    liveEditorAiThumb: string;
    liveEditorUploadThumb: string;
    liveEditorThumbText: string;
    liveEditorClose: string;
    sortViews: string;
    sortRetention: string;
    sortDate: string;
    emptyTitle: string;
    emptyDesc: string;
    badgeShort: string;
    badgeLongform: string;
    badgeHighRetention: string;
    badgeTopPerformer: string;
    viewsLabel: string;
    retentionLabel: string;
    engagementLabel: string;
    subsLabel: string;
    secUnit: string;
  };
  blueprints: {
    title: string;
    subtitle: string;
    noChannelNotice: string;
    filterAll: string;
    filterVideo: string;
    filterShort: string;
    newButton: string;
    aiBarLabel: string;
    aiGoalPlaceholder: string;
    aiGenerateButton: string;
    aiGenerating: string;
    aiThinkingBanner: string;
    aiGeneratedToast: string;
    emptyTitle: string;
    emptyDesc: string;
    kindVideo: string;
    kindShort: string;
    defaultBadge: string;
    splitModes: {
      single: string;
      chapters: string;
      scenes: string;
    };
    blockTypes: {
      cold_open: string;
      intro: string;
      chapter: string;
      effects_audio: string;
      outro: string;
      custom: string;
    };
    durationMin: string;
    durationSec: string;
    assetAttached: string;
    edit: string;
    delete: string;
    confirmDelete: string;
    createdToast: string;
    updatedToast: string;
    deletedToast: string;
    editor: {
      createTitle: string;
      editTitle: string;
      nameLabel: string;
      namePlaceholder: string;
      kindLabel: string;
      durationLabel: string;
      splitModeLabel: string;
      structureTitle: string;
      addBlock: string;
      blockType: string;
      blockTitle: string;
      blockDuration: string;
      blockInstructions: string;
      blockAssetPath: string;
      pickAsset: string;
      moveUp: string;
      moveDown: string;
      removeBlock: string;
      audioNotesLabel: string;
      audioNotesPlaceholder: string;
      rulesLabel: string;
      rulesPlaceholder: string;
      defaultToggle: string;
      save: string;
      saving: string;
      cancel: string;
      nameRequired: string;
    };
  };
  queue: {
    title: string;
    subtitle: string;
    runningTitle: string;
    queuedTitle: string;
    recentTitle: string;
    emptyRunning: string;
    emptyQueued: string;
    emptyRecent: string;
    heavyLimitLabel: string;
    heavyLimitHint: string;
    reasonResource: string;
    reasonConflict: string;
    heavyBadge: string;
    lightBadge: string;
    cancel: string;
    retry: string;
    types: {
      ai_generate: string;
      render: string;
      publish: string;
      channel_check: string;
      channel_sync: string;
      revise: string;
      package_ai: string;
      tool_install: string;
    };
  };
  studio: {
    backDrafts: string;
    saved: string;
    saveChanges: string;
    steps: {
      1: string;
      2: string;
      3: string;
      4: string;
    };
    layouts: {
      balanced: string;
      gallery: string;
      timeline: string;
    };
    step1: {
      title: string;
      subtitle: string;
      dropTitle: string;
      dropHint: string;
      pickFiles: string;
      emptyMedia: string;
      remove: string;
      goToStudio: string;
    };
    step2: {
      shelfVideos: string;
      shelfShorts: string;
      emptyShelf: string;
      noPreviewMedia: string;
      frame169: string;
      frame916: string;
      playClipLoop: string;
      stopLoop: string;
      actionsTitle: string;
      renderButton: string;
      rendering: string;
      goPackage: string;
      aiCardTitle: string;
      formatLabel: string;
      targetClipsLabel: string;
      paceLabel: string;
      generateButton: string;
      generating: string;
      needMediaWarning: string;
      tracksTitle: string;
      addSegment: string;
      emptySegments: string;
      emptyProducedSegments: string;
      hookScore: string;
      start: string;
      end: string;
      included: string;
      excluded: string;
      moveLeft: string;
      moveRight: string;
      deleteSegment: string;
      newSegmentDefault: string;
      volume: string;
      roleRaw: string;
      roleProduced: string;
      roleShort: string;
      deleteMedia: string;
      confirmDeleteRawWithProduced: string;
      confirmDeleteProducedCascade: string;
      confirmDeleteShort: string;
      confirmDeleteRaw: string;
      blueprintLabel: string;
      blueprintDefault: string;
      sourceProducedHint: string;
      rawGenerateTitle: string;
      rawTabLong: string;
      rawTabShorts: string;
      rawNotePlaceholder: string;
      rawCtaLong: string;
      rawCtaShorts: string;
      rawCtaHint: string;
      autoRenderLabel: string;
      producedShortsTitle: string;
      producedShortsCta: string;
      producedShortsEmptyBp: string;
      noFilteredBlueprints: string;
      assetBadge: string;
      segmentEditorTitle: string;
      segmentLabel: string;
      segmentStart: string;
      segmentEnd: string;
      setStartPlayhead: string;
      setEndPlayhead: string;
      swapTitle: string;
      analyzeVideoBtn: string;
      analyzingVideo: string;
      reanalyzeBtn: string;
      analysisReady: string;
      analysisNoMoments: string;
      analysisLowMotion: string;
      analysisModelLabel: string;
      momentKinds: {
        all: string;
        comedy: string;
        action: string;
        reaction: string;
        story: string;
      };
      watchMoment: string;
      swapMoment: string;
      swappedToast: string;
      qcTitle: string;
      qcLintTitle: string;
      qcLintPass: string;
      qcRunBtn: string;
      qcRunning: string;
      qcPass: string;
      qcWarn: string;
      qcFail: string;
      qcNoIssues: string;
      qcNotRun: string;
    };
    revision: {
      cardTitle: string;
      shortCardTitle: string;
      targetVideo: string;
      targetShort: string;
      originalLabel: string;
      activeBadge: string;
      notePlaceholder: string;
      markTimestamp: string;
      createButton: string;
      creating: string;
      historyTitle: string;
      emptyHistory: string;
      switchSuccess: string;
      deleteTitle: string;
      clearTimestamp: string;
      presets: {
        tighter_hook: string;
        faster_pace: string;
        add_captions: string;
        punchier_audio: string;
        reframe_9_16: string;
      };
    };
    step3: {
      title: string;
      subtitle: string;
      tabs: {
        copy: string;
        visuals: string;
        settings: string;
      };
      regenerateAll: string;
      regenerating: string;
      videoTitle: string;
      videoTitlePlaceholder: string;
      aiTitlesButton: string;
      titleOptionsLabel: string;
      titleOptionsHint: string;
      alternativeLabel: string;
      makeMainTitle: string;
      activeMainTitle: string;
      description: string;
      descriptionPlaceholder: string;
      aiDescButton: string;
      pinnedComment: string;
      pinnedCommentPlaceholder: string;
      copy: string;
      copied: string;
      angleBracketWarning: string;
      cleanTags: string;
      tagsCleaned: string;
      byteUnit: string;
      tagsOverLimit: string;
      descOverLimit: string;
      category: string;
      defaultLanguage: string;
      madeForKids: string;
      madeForKidsHint: string;
      containsSyntheticMedia: string;
      containsSyntheticMediaHint: string;
      relatedVideo: string;
      relatedVideoNone: string;
      relatedVideoCustomId: string;
      relatedVideoCopyTitle: string;
      tags: string;
      tagsPlaceholder: string;
      addTag: string;
      shortsToggle: string;
      shortsHint: string;
      privacy: string;
      privacyPrivate: string;
      privacyUnlisted: string;
      privacyPublic: string;
      privacyScheduled: string;
      scheduleAt: string;
      playlistsTitle: string;
      playlistsSearchPlaceholder: string;
      playlistsSelected: string;
      playlistsMaxHint: string;
      playlistsEmpty: string;
      playlistsLoading: string;
      playlistsNoChannel: string;
      newPlaylistPlaceholder: string;
      addPlaylist: string;
      playlistAdded: string;
      thumbnailTitle: string;
      thumbnailBriefPlaceholder: string;
      aiThumbnailButton: string;
      uploadThumbnail: string;
      captureFrame: string;
      captureFrameNoMedia: string;
      thumbnailUploaded: string;
      frameCaptured: string;
      thumbnailTooLarge: string;
      frameLabel: string;
      aiCoverBadge: string;
      videoFrameBadge: string;
      composerTitle: string;
      composerHeadlineLabel: string;
      composerHeadlinePlaceholder: string;
      composerSuggest: string;
      composerBadgeLabel: string;
      composerBadgePlaceholder: string;
      composerPositionLabel: string;
      composerPositions: {
        bottom: string;
        center: string;
        top: string;
      };
      composerStyleLabel: string;
      composerStyles: {
        crimson: string;
        gold: string;
        clean: string;
      };
      composerApply: string;
      composerApplying: string;
      composerApplied: string;
      composerHint: string;
      composerEmptyHeadline: string;
      composerNoBase: string;
      previewTitle: string;
      previewChannelFallback: string;
      previewJustNow: string;
      approvalTitle: string;
      approvalHint: string;
      savePackage: string;
      goPublish: string;
      aiQueued: string;
      channelDefaultsTitle: string;
      channelDefaultsHint: string;
      channelDefaultsAutoSave: string;
      channelDefaultsSaveBtn: string;
      channelDefaultsApplyBtn: string;
      channelDefaultsSaved: string;
      channelDefaultsApplied: string;
      thumbnailLimitHint: string;
    };
    step4: {
      title: string;
      subtitle: string;
      rendersTitle: string;
      noRenders: string;
      goRender: string;
      channelCardTitle: string;
      permissionCheck: string;
      approvalLabel: string;
      publishButton: string;
      publishing: string;
      receiptsTitle: string;
      noReceipts: string;
      noChannelWarning: string;
      selectRenderWarning: string;
      pinnedCommentTitle: string;
      deleteExport: string;
      deleteExportConfirm: string;
      exportDeleted: string;
      fileMissing: string;
      fileMissingHint: string;
      checkChannelButton: string;
      reconnectChannelButton: string;
      channelExpiredNotice: string;
      channelDisconnectedNotice: string;
      uploadStarted: string;
      uploadingProgress: string;
      openOnYouTube: string;
      openInStudio: string;
      jobCompleted: string;
      jobFailed: string;
      jobQueued: string;
      jobRunning: string;
      uploadWarnings: string;
      packageSummaryTitle: string;
      packageSummaryEdit: string;
      packageUnsavedWarning: string;
      packageSaveNow: string;
      packageNoTitle: string;
      packageNoDescription: string;
      packageNoPlaylists: string;
      packageThumbReady: string;
      packageNoThumb: string;
      visibilityTitle: string;
      visibilityPrivateDesc: string;
      visibilityUnlistedDesc: string;
      visibilityPublicDesc: string;
      visibilityScheduledDesc: string;
      scheduleTimeLabel: string;
      scheduleFutureRequired: string;
      scheduleQuickTomorrow: string;
      scheduleQuickPlus2h: string;
    };
  };
  settings: {
    title: string;
    subtitle: string;
    workspaceSection: string;
    workspacePathLabel: string;
    workspaceChange: string;
    importModeLabel: string;
    appearanceSection: string;
    themeLabel: string;
    themeDark: string;
    themeLight: string;
    themeSystem: string;
    languageLabel: string;
    oauthSection: string;
    oauthDesc: string;
    mediaEngineSection: string;
    mediaEngineDesc: string;
    audioSection: string;
    audioProfileLabel: string;
    audioProfileHint: string;
    audioProfiles: {
      auto: string;
      single: string;
      obs_game_discord_mic: string;
      obs_discord_game_mic: string;
    };
    available: string;
    notFound: string;
    installedSystem: string;
    installedManaged: string;
    installTool: string;
    installMissingTools: string;
    installingTool: string;
    toolInstallQueued: string;
    toolInstallDone: string;
    whisperModelLabel: string;
    whisperModelInstalled: string;
    whisperModelDownload: string;
    whisperModels: {
      "large-v3-turbo-q5_0": { name: string; hint: string };
      small: { name: string; hint: string };
      base: { name: string; hint: string };
    };
    advancedSection: string;
    advancedHint: string;
    aiProviderLabel: string;
    aiProviderAuto: string;
    updatesSection: string;
    updatesDesc: string;
    currentVersion: string;
    updateCheck: string;
    updateChecking: string;
    updateDownloading: string;
    updateInstall: string;
    updateInstalling: string;
    updateStatusIdle: string;
    updateStatusUpToDate: string;
    updateStatusReady: string;
    updateStatusDevelopment: string;
    updateStatusPackageManager: string;
    updateStatusError: string;
    updateErrorDownload: string;
    updateErrorInstall: string;
    updateErrorBusy: string;
    updateErrorGeneric: string;
    updatePillTitle: string;
    updateModeLabel: string;
    updateModeNotify: string;
    updateModeAuto: string;
    updateModeManual: string;
    updatePreviewButton: string;
    updatePopoverTitle: string;
    updatePopoverDesc: string;
    updatePopoverPreviewBadge: string;
    updatePopoverPreviewDesc: string;
    updatePopoverInstallNow: string;
    updatePopoverLater: string;
    saved: string;
  };
  shortsStudio: {
    title: string;
    tabGenerate: string;
    tabManage: string;
    presetLabel: string;
    presets: {
      auto: string;
      komedi: string;
      komik_aksiyon: string;
      olay_arki: string;
      ani_hata: string;
      tepki: string;
    };
    trackingTargetLabel: string;
    trackingTargetPlaceholder: string;
    trackNowButton: string;
    trackingActive: string;
    clickStageHint: string;
    safeZoneToggle: string;
    manualControlsToggle: string;
    countLabel: string;
    generateButton: string;
    generating: string;
    replaceExisting: string;
    goalPlaceholder: string;
    framingLabel: string;
    framing: {
      blur_bg: string;
      roomy_crop: string;
      action_crop: string;
      smart_follow: string;
      center_crop: string;
      full_fit: string;
      split_zoom: string;
    };
    framingHints: {
      blur_bg: string;
      roomy_crop: string;
      action_crop: string;
      smart_follow: string;
      center_crop: string;
      full_fit: string;
      split_zoom: string;
    };
    zoomStyleLabel: string;
    zoomStyles: {
      off: string;
      punch: string;
      dramatic: string;
      smooth_hold: string;
      crash: string;
    };
    zoomStrengthLabel: string;
    zoomHoldLabel: string;
    zoomAtLabel: string;
    zoomFocusLabel: string;
    setCurrentTime: string;
    clearZoomPoint: string;
    sfxLabel: string;
    sfxLevels: {
      off: string;
      subtle: string;
      punchy: string;
    };
    captionsLabel: string;
    animatedCaptions: string;
    autoReplay: string;
    editorTitle: string;
    saveShort: string;
    renderOne: string;
    batchRender: string;
    selectAll: string;
    previewShort: string;
    deleteShort: string;
    aiReviseTitle: string;
    aiRevisePlaceholder: string;
    aiReviseButton: string;
    aiTuneBlueprintTitle: string;
    aiTuneBlueprintPlaceholder: string;
    aiTuneBlueprintButton: string;
    emptyDrafts: string;
    status: {
      draft: string;
      rendering: string;
      ready: string;
      failed: string;
    };
  };
  errors: {
    bootstrapFailed: string;
    retry: string;
    generic: string;
  };
}

const tr: Dictionary = {
  appName: "AtrisShare",
  nav: {
    channels: "Kanallar",
    drafts: "Taslaklar",
    settings: "Ayarlar",
    queue: "Kuyruk",
    commandHint: "Komutlar"
  },
  commandPalette: {
    title: "Komut Paleti",
    placeholder: "Komut veya ekran ara...",
    empty: "Eşleşen komut bulunamadı.",
    groupNavigation: "Gezinme",
    groupStudio: "Stüdyo Adımları",
    groupActions: "Hızlı İşlemler",
    goHub: "Kanal Merkezine Git",
    goDrafts: "Taslaklara Git",
    openQueue: "Akıllı Kuyruğu Aç",
    openSettings: "Ayarları Aç",
    toggleTheme: "Koyu / Açık Temayı Değiştir",
    toggleLanguage: "Dili Değiştir (TR / EN)",
    shortcutHint: "↑↓ Gez · Enter Seç · Esc Kapat"
  },
  aiSelector: {
    buttonPrefix: "AI",
    tooltip: "AI Sağlayıcı ve Model Seç",
    title: "AI Motoru & Model",
    subtitle: "Tüm ekranlarda anında uygulanır",
    installed: "Kurulu",
    notInstalled: "Kurulu Değil",
    defaultModel: "Varsayılan",
    modelsLabel: "Model Seçimi",
    refresh: "Yenile",
    autoLabel: "Otomatik",
    localLabel: "Yerel Motor",
    emptyModels: "Ek model bulunamadı; varsayılan kullanılır.",
    searchPlaceholder: "Model ara...",
    noSearchMatch: "Eşleşen model bulunamadı.",
    customModelPlaceholder: "Özel model ID...",
    applyCustomModel: "Uygula",
    saved: "AI seçimi güncellendi."
  },
  titlebar: {
    themeDark: "Koyu Tema",
    themeLight: "Açık Tema",
    minimize: "Küçült",
    maximize: "Büyüt",
    close: "Kapat"
  },
  status: {
    connected: "Bağlı",
    expired: "Süresi Doldu",
    missing_permissions: "Eksik İzin",
    disconnected: "Bağlı Değil",
    localWorkspace: "Yerel Alan",
    loading: "Yükleniyor...",
    saving: "Kaydediliyor...",
    ready: "Hazır",
    draft: "taslak",
    approved: "onaylı",
    queued: "Sırada",
    running: "Çalışıyor",
    completed: "Tamamlandı",
    failed: "Hata",
    cancelled: "İptal",
    published: "Yayınlandı",
    rendering: "Render Alınıyor"
  },
  permissions: {
    read: "Okuma",
    analytics: "Analitik",
    upload: "Yükleme",
    thumbnails: "Kapak"
  },
  format: {
    shorts: "Shorts 9:16",
    shortsDesc: "Dikey, yüksek tempolu kısa videolar",
    long: "Uzun 16:9",
    longDesc: "Yatay uzun format YouTube videosu",
    montage: "Montaj",
    montageDesc: "Seçili kliplerden dinamik derleme"
  },
  pace: {
    fast: "Hızlı",
    balanced: "Dengeli",
    story: "Hikaye"
  },
  importMode: {
    copy: "Kopyala",
    move: "Taşı",
    copyHint: "Orijinal dosyalar yerinde kalır, çalışma klasörüne kopyalanır.",
    moveHint: "Dosyalar doğrudan çalışma klasörüne taşınır."
  },
  hub: {
    title: "Çoklu YouTube Kanal Merkezi",
    subtitle: "Kanallarınızı ayrı çalışma alanlarında yönetin, doğrudan tam ekran stüdyoya girin.",
    createLocalChannel: "Kanal Alanı Oluştur",
    connectYouTube: "YouTube Bağla",
    oauthSetup: "OAuth Kurulumu",
    clientConfigured: "OAuth Hazır",
    clientMissing: "OAuth Kurulumu Gerekli",
    workspaceLabel: "Çalışma Klasörü",
    changeFolder: "Klasörü Değiştir",
    subscribers: "Abone",
    videos: "Video",
    draftsCount: "taslak",
    lastChecked: "Son kontrol",
    checkConnection: "Kontrol Et",
    reconnectButton: "Yeniden Bağla",
    expiredHint: "Oturum süresi doldu. Yeniden bağlandığında projelerin ve blueprint'lerin korunur.",
    missingPermissionsHint: "Bazı YouTube izinleri eksik. Yeniden bağlanarak izinleri güncelleyebilirsin.",
    disconnectChannel: "Bağlantıyı Kes",
    deleteChannel: "Kanalı Sil",
    enterStudio: "Stüdyoya Gir",
    emptyTitle: "İlk kanal alanınızı oluşturun veya YouTube bağlayın",
    emptyDesc: "OAuth kurulumu yapmadan da yerel kanal alanları açıp videolarınızı ve taslaklarınızı hemen düzenleyebilirsiniz.",
    onboardingBadge: "İlk Kurulum",
    onboardingTitle: "AtrisShare Stüdyosuna Hoş Geldiniz",
    onboardingDesc: "Birkaç hızlı adımda çalışma alanınızı hazırlayın, YouTube kanalınızı bağlayın veya yerel bir alan açarak AI Shorts üretmeye başlayın.",
    onboardingStep1Title: "1. Çalışma Klasörünü Seç",
    onboardingStep1Desc: "Ham videolarınız ve kurgu çıktılarınız için yerel klasörünüzü belirleyin.",
    onboardingStep2Title: "2. YouTube Kanalını Bağla",
    onboardingStep2Desc: "OAuth ile kanalınızı bağlayın veya hemen yerel bir kanal alanı oluşturun.",
    onboardingStep3Title: "3. Videonu Bırak & AI Shorts Üret",
    onboardingStep3Desc: "Videoyu sürükleyin; AI otomatik kesit, başlık ve kapak hazırlasın.",
    onboardingOAuthBtn: "OAuth Kurulum Sihirbazı",
    onboardingLocalBtn: "Yerel Kanal Alanı Oluştur",
    onboardingFolderBtn: "Klasörü Değiştir",
    generalDrafts: "Genel Taslaklar",
    generalDraftsDesc: "Henüz bir kanala atanmamış tüm videolar ve taslaklar",
    localModalTitle: "Yeni Kanal Alanı Oluştur",
    localModalDesc: "Bu kanala ait video taslaklarını ayrı tutmak için bir başlık girin. OAuth bağlantısını daha sonra ekleyebilirsiniz.",
    channelNameLabel: "Kanal Adı",
    channelNamePlaceholder: "Örn: Oynexa Gaming",
    channelHandleLabel: "Kullanıcı Adı (Opsiyonel)",
    channelHandlePlaceholder: "@oynexagaming",
    createButton: "Kanal Alanı Oluştur",
    cancel: "İptal",
    channelCreated: "Kanal alanı oluşturuldu."
  },
  drafts: {
    backToChannels: "Kanallar",
    tabs: {
      drafts: "Taslaklar",
      blueprints: "Blueprints",
      analytics: "Kanal & Analitik"
    },
    filters: {
      all: "Tümü",
      drafts: "Taslaklar",
      ready: "Hazır"
    },
    dropzoneTitle: "Video Bırak veya Seç → Yeni Taslak",
    dropzoneSubtitle: "Bıraktığınız dosyalar doğrudan bu kanal için yeni bir taslak oluşturur.",
    dropzoneHint: "MP4, MOV, MKV, WEBM",
    pickVideos: "Dosya Seç",
    newDraft: "Boş Taslak",
    emptyTitle: "Bu kanalda henüz taslak yok",
    emptyDesc: "Yukarıya bir video sürükleyin veya Boş Taslak ile stüdyoya başlayın.",
    clips: "klip",
    segments: "kesit",
    exports: "çıktı",
    openStudio: "Stüdyoda Aç",
    deleteDraft: "Sil",
    confirmDeleteDraft: "Bu taslak ve yerel kesit kayıtları silinsin mi?",
    unassigned: "Genel Taslaklar"
  },
  oauth: {
    title: "YouTube OAuth Kurulum Sihirbazı",
    description: "AtrisShare açık kaynaklı ve yerel önceliklidir. Kendi Google Cloud Desktop OAuth istemcinizi 3 adımda güvenle bağlayın.",
    step1Pill: "1. Google Cloud",
    step2Pill: "2. Masaüstü İstemcisi",
    step3Pill: "3. JSON Yükle & Bağlan",
    step1: "1. Google Cloud Console'da YouTube Data API v3'ü etkinleştirin.",
    step1Heading: "Google Cloud API'lerini Etkinleştirin",
    step1Hint: "API Kitaplığını açın ve aşağıdaki iki servisi aratıp etkinleştirin. Kopyalamak için etiketlere tıklayın.",
    openCloudLibrary: "Google Cloud API Kitaplığını Aç",
    enableApisLabel: "Etkinleştirilecek API'ler",
    copyApi: "Kopyala",
    copiedApi: "Kopyalandı",
    step2: "2. Desktop App türünde bir OAuth 2.0 Client ID oluşturun ve JSON indirin.",
    step2Heading: "OAuth 2.0 Masaüstü İstemcisi Oluşturun",
    step2Hint: "Kimlik Bilgileri sayfasından bir masaüstü uygulaması istemcisi oluşturup JSON dosyasını bilgisayarınıza indirin.",
    openCloudCredentials: "Kimlik Bilgileri Sayfasını Aç",
    step2Bullet1: "Oluştur → OAuth istemci kimliği (OAuth Client ID) seçeneğini tıklayın.",
    step2Bullet2: "Uygulama türü olarak Masaüstü uygulaması (Desktop app) seçin.",
    step2Bullet3: "Oluşturulan istemci için JSON İndir butonuna tıklayın.",
    step3: "3. JSON dosyasını aşağıya yükleyin veya yapıştırın (yalnızca yerel DPAPI kasasında saklanır).",
    step3Heading: "JSON Dosyasını Yükleyin & Bağlanın",
    dropJsonTitle: "client_secret_*.json dosyasını sürükleyin",
    dropJsonHint: "veya dosya seçmek için tıklayın (yalnızca yerel DPAPI kasasında saklanır)",
    uploadJson: "JSON Dosyası Seç",
    pasteLabel: "veya JSON İçeriğini Yapıştırın",
    pastePlaceholder: "{\"installed\":{\"client_id\":\"...\",\"client_secret\":\"...\"}}",
    jsonValidBadge: "Geçerli Desktop OAuth JSON",
    jsonInvalidBadge: "Geçersiz JSON biçimi",
    jsonMissingClientId: "installed.client_id alanı bulunamadı",
    backButton: "Geri",
    nextButton: "Devam Et",
    saveButton: "Güvenli Olarak Kaydet",
    saveAndConnectButton: "Kaydet ve YouTube'a Bağlan →",
    saving: "Kaydediliyor...",
    cancel: "İptal",
    invalidJson: "Geçerli bir Google Desktop OAuth JSON içeriği girin (installed.client_id gerekli).",
    saved: "OAuth istemcisi güvenli kasaya kaydedildi.",
    connectWindowOpened: "Tarayıcıda yetkilendirme penceresi açıldı.",
    connectedToast: "YouTube kanalı bağlandı"
  },
  dropOverlay: {
    title: "Videoları Buraya Bırak",
    subtitle: "Dosyalar otomatik olarak çalışma klasörüne aktarılacak.",
    hint: "MP4 · MOV · MKV · WEBM · AVI · M4V"
  },
  importProgress: {
    copying: "Çalışma klasörüne aktarılıyor...",
    analyzing: "Kapak ve medya analizi hazırlanıyor...",
    done: "İçe aktarma tamamlandı.",
    filesLabel: "dosya"
  },
  analytics: {
    title: "Kanal Performansı & Analitik",
    subtitle: "Gerçek YouTube verileriyle Shorts süresini, tempoyu ve anahtar kelimeleri otomatik optimize edin.",
    syncButton: "YouTube'dan Senkronize Et",
    syncing: "Senkronize Ediliyor...",
    syncQueued: "Kanal analizi senkronizasyonu kuyruğa alındı.",
    syncComplete: "Kanal analitiği güncellendi.",
    lastSynced: "Son senkronizasyon",
    neverSynced: "Henüz senkronize edilmedi",
    localChannelNotice: "Bu yerel bir kanal alanıdır. YouTube Analytics verilerini çekmek için OAuth ile kanalınızı bağlayın.",
    kpiTotalViews: "Toplam İzlenme",
    kpiAvgRetention: "Ort. Tutma %",
    kpiAvgEngagement: "Etkileşim %",
    kpiShortsVsLong: "Shorts vs Normal Ort.",
    kpiShortsShort: "Shorts",
    kpiLongShort: "Video",
    strategyTitle: "Dinamik AI Shorts Stratejisi",
    strategyBadge: "Veriye Dayalı",
    optimalDuration: "Önerilen Short Süresi",
    recommendedPace: "Önerilen Tempo",
    topKeywords: "En Çok Tutan Anahtar Kelimeler",
    noKeywords: "Anahtar kelime analizi için kanalınızı senkronize edin.",
    insightsTitle: "Öne Çıkan İçgörüler",
    clipCandidatesTitle: "Shorts'a Dönüştürülebilecek En İyi Normal Videolar",
    clipCandidatesEmpty: "Henüz normal video adayı bulunamadı.",
    startShortCta: "Bu Stratejiyle Yeni Short Başlat",
    videosTitle: "Yayınlanan Videolar & Shorts",
    filterAll: "Tümü",
    filterShorts: "Shorts",
    filterLongform: "Normal Videolar",
    filterUnlistedPrivate: "Liste Dışı / Gizli",
    editVideoButton: "Düzenle",
    privacyPublic: "Herkese Açık",
    privacyUnlisted: "Liste Dışı",
    privacyPrivate: "Gizli",
    privacyScheduled: "Zamanlanmış",
    liveEditorTitle: "Canlı YouTube Video Düzenleyici",
    liveEditorSubtitle: "Mevcut veya liste dışı videonun başlığını, kapağını, açıklamasını ve görünürlüğünü YouTube'da doğrudan güncelle.",
    liveEditorLoading: "YouTube'dan canlı video bilgileri alınıyor...",
    liveEditorApproval: "Değişiklikleri kontrol ettim; bu YouTube videosunu canlı olarak güncellemeyi onaylıyorum.",
    liveEditorSaveButton: "YouTube'da Güncelle",
    liveEditorSaving: "YouTube'da güncelleniyor...",
    liveEditorSaved: "YouTube videosu başarıyla güncellendi!",
    liveEditorAiAll: "AI ile Yenile",
    liveEditorAiTitles: "AI Başlıklar",
    liveEditorAiDesc: "AI Açıklama",
    liveEditorAiThumb: "AI Kapak Üret",
    liveEditorUploadThumb: "Görsel Yükle",
    liveEditorThumbText: "Kapağa Yazı Ekle",
    liveEditorClose: "Kapat",
    sortViews: "İzlenme",
    sortRetention: "Tutma %",
    sortDate: "Tarih",
    emptyTitle: "Henüz senkronize edilmiş video yok",
    emptyDesc: "YouTube'dan son videolarınızı ve izlenme/tutma metriklerini çekmek için yukarıdaki Senkronize Et butonuna tıklayın.",
    badgeShort: "Short",
    badgeLongform: "Video",
    badgeHighRetention: "Yüksek Tutma",
    badgeTopPerformer: "En İyi",
    viewsLabel: "izlenme",
    retentionLabel: "tutma",
    engagementLabel: "etkileşim",
    subsLabel: "abone",
    secUnit: "sn"
  },
  blueprints: {
    title: "Kanal Blueprint'leri",
    subtitle: "Video ve Shorts yapısını, kurgu bloklarını, ses/efekt notlarını ve AI kurallarını kanala özel yönetin.",
    noChannelNotice: "Blueprint yönetmek için önce bir YouTube veya yerel kanal alanı seçin.",
    filterAll: "Tümü",
    filterVideo: "Video Blueprint",
    filterShort: "Shorts Blueprint",
    newButton: "+ Yeni Blueprint",
    aiBarLabel: "AI ile Blueprint Tasarla",
    aiGoalPlaceholder: "Örn: Yüksek tutmalı, 20 sn önizlemeli ve dinamik müzik geçişli oyun bölümü...",
    aiGenerateButton: "AI ile Oluştur",
    aiGenerating: "Tasarlanıyor...",
    aiThinkingBanner: "AI (CLI) analiz ediyor ve Blueprint tasarlıyor...",
    aiGeneratedToast: "AI kanal analitiğine göre Blueprint oluşturdu.",
    emptyTitle: "Bu filtrede Blueprint bulunamadı",
    emptyDesc: "Yeni bir Blueprint oluşturun veya AI ile kanal analitiğinize uygun bir şablon tasarlatın.",
    kindVideo: "Video",
    kindShort: "Short",
    defaultBadge: "Varsayılan",
    splitModes: {
      single: "Tek Parça",
      chapters: "Bölümlü",
      scenes: "Sahne Bazlı"
    },
    blockTypes: {
      cold_open: "Önizleme",
      intro: "Intro",
      chapter: "Ana Bölümler",
      effects_audio: "Efekt / Ses",
      outro: "Outro",
      custom: "Özel Blok"
    },
    durationMin: "dk",
    durationSec: "sn",
    assetAttached: "Dosya Bağlı",
    edit: "Düzenle",
    delete: "Sil",
    confirmDelete: "Bu Blueprint silinsin mi?",
    createdToast: "Blueprint oluşturuldu.",
    updatedToast: "Blueprint güncellendi.",
    deletedToast: "Blueprint silindi.",
    editor: {
      createTitle: "Yeni Blueprint Oluştur",
      editTitle: "Blueprint Düzenle",
      nameLabel: "Blueprint Adı",
      namePlaceholder: "Örn: Önizlemeli Bölüm (25 dk)",
      kindLabel: "Format Türü",
      durationLabel: "Hedef Süre (saniye)",
      splitModeLabel: "Bölme Modu",
      structureTitle: "Kurgu Akış Blokları",
      addBlock: "Blok Ekle",
      blockType: "Blok Tipi",
      blockTitle: "Başlık",
      blockDuration: "Süre (sn)",
      blockInstructions: "AI Yönergesi / Notlar",
      blockAssetPath: "Dosya Yolu (Opsiyonel Intro/Outro)",
      pickAsset: "Dosya Seç",
      moveUp: "Yukarı taşı",
      moveDown: "Aşağı taşı",
      removeBlock: "Bloğu kaldır",
      audioNotesLabel: "Ses & SFX Notları",
      audioNotesPlaceholder: "Müzik geçişleri, ducking, ses efektleri...",
      rulesLabel: "AI Kuralları & Tempo",
      rulesPlaceholder: "Kesim kuralları, kanca stratejisi, kaçınılacak kısımlar...",
      defaultToggle: "Varsayılan olarak işaretle",
      save: "Kaydet",
      saving: "Kaydediliyor...",
      cancel: "İptal",
      nameRequired: "Lütfen bir Blueprint adı girin."
    }
  },
  queue: {
    title: "Akıllı İş Kuyruğu",
    subtitle: "Paralel iş zamanlayıcı ve çakışma koruması",
    runningTitle: "Çalışanlar (Paralel)",
    queuedTitle: "Sırada (Kuyruk)",
    recentTitle: "Son İşlemler",
    emptyRunning: "Şu an çalışan iş yok.",
    emptyQueued: "Bekleyen iş yok.",
    emptyRecent: "Henüz tamamlanmış işlem yok.",
    heavyLimitLabel: "Paralel Ağır İş Limiti",
    heavyLimitHint: "FFmpeg render ve AI kurgu işleri için eşzamanlı slot sayısı (1–4).",
    reasonResource: "Kaynak limiti",
    reasonConflict: "Proje kilidi",
    heavyBadge: "Ağır",
    lightBadge: "Hafif",
    cancel: "İptal",
    retry: "Tekrar Dene",
    types: {
      ai_generate: "AI Kurgu",
      render: "MP4 Render",
      publish: "YouTube Yayın",
      channel_check: "Kanal Kontrol",
      channel_sync: "Kanal Senkronizasyon",
      revise: "Yeni Versiyon",
      package_ai: "AI Paket",
      tool_install: "Araç Kurulumu"
    }
  },
  studio: {
    backDrafts: "Taslaklar",
    saved: "Değişiklikler kaydedildi.",
    saveChanges: "Kaydet",
    steps: {
      1: "1. Medya",
      2: "2. Stüdyo & Timeline",
      3: "3. Başlık & Kapak",
      4: "4. Yayınla"
    },
    layouts: {
      balanced: "Dengeli",
      gallery: "Galeri",
      timeline: "Timeline"
    },
    step1: {
      title: "Kaynak Medyalar",
      subtitle: "Ham videoları ekleyin, ardından tam ekran kurgu stüdyosuna geçin.",
      dropTitle: "Videoları buraya bırakın",
      dropHint: "MP4, MOV, MKV, WEBM desteklenir",
      pickFiles: "Video Seç",
      emptyMedia: "Henüz kaynak video eklenmedi.",
      remove: "Kaldır",
      goToStudio: "Stüdyoya Geç"
    },
    step2: {
      shelfVideos: "Videolar",
      shelfShorts: "Shorts",
      emptyShelf: "Öğe yok",
      noPreviewMedia: "Önizleme için 1. Medya adımından video ekleyin.",
      frame169: "16:9",
      frame916: "9:16 Shorts",
      playClipLoop: "Aktif Kesiti Oynat",
      stopLoop: "Döngüyü Durdur",
      actionsTitle: "Onay & İşlemler",
      renderButton: "MP4 Render Al",
      rendering: "Render Kuyruğunda...",
      goPackage: "Başlık & Kapağa Geç",
      aiCardTitle: "AI Shorts & Kurgu",
      formatLabel: "Format",
      targetClipsLabel: "Hedef Klip",
      paceLabel: "Tempo",
      generateButton: "AI Kurgu Oluştur",
      generating: "Kuyruğa Ekleniyor...",
      needMediaWarning: "Önce en az bir video ekleyin.",
      tracksTitle: "Timeline & Kesitler",
      addSegment: "Kesit Ekle",
      emptySegments: "Henüz kesit yok. AI Kurgu çalıştırın veya + Kesit Ekle ile başlayın.",
      emptyProducedSegments: "Bu üretilen video hazır. Sağdan Shorts üretebilir veya + Kesit Ekle ile kırpabilirsiniz.",
      hookScore: "Skor",
      start: "Baş",
      end: "Son",
      included: "Dahil",
      excluded: "Hariç",
      moveLeft: "Sola taşı",
      moveRight: "Sağa taşı",
      deleteSegment: "Kesiti sil",
      newSegmentDefault: "Kesit",
      volume: "Ses",
      roleRaw: "Ham Kayıt",
      roleProduced: "Üretilen Video",
      roleShort: "Short",
      deleteMedia: "Medyayı Sil",
      confirmDeleteRawWithProduced: "Ham kayıt silinir, üretilen videolar korunur. Devam edilsin mi?",
      confirmDeleteProducedCascade: "Bu video ve bağlı {count} Short birlikte silinecek. Devam edilsin mi?",
      confirmDeleteShort: "Bu Short klibi silinsin mi?",
      confirmDeleteRaw: "Bu ham kayıt silinsin mi?",
      blueprintLabel: "Blueprint",
      blueprintDefault: "Varsayılan / Blueprint seç...",
      sourceProducedHint: "Kaynak: {name} → Bağlı Shorts Üret",
      rawGenerateTitle: "Ham Kayıttan Üret",
      rawTabLong: "Uzun Video Üret (16:9)",
      rawTabShorts: "Shorts Üret (9:16)",
      rawNotePlaceholder: "Bu bölümde neye odaklanılsın?",
      rawCtaLong: "AI ile Video Oluştur",
      rawCtaShorts: "AI ile Shorts Oluştur",
      rawCtaHint: "Kurgu kesitleri ve YouTube başlık/kapak paketi arka planda birlikte hazırlanır.",
      autoRenderLabel: "Kurgu sonrası MP4'ü otomatik birleştir",
      producedShortsTitle: "Bu Videodan Shorts Üret (9:16)",
      producedShortsCta: "AI ile Shorts Üret",
      producedShortsEmptyBp: "Shorts Blueprint seç veya varsayılanla devam et",
      noFilteredBlueprints: "Bu formatta özel Blueprint yok (varsayılan kullanılır).",
      assetBadge: "Intro/Dosya",
      segmentEditorTitle: "Kesit & Önizleme Düzenleyici",
      segmentLabel: "Kesit Adı",
      segmentStart: "Başlangıç",
      segmentEnd: "Bitiş",
      setStartPlayhead: "[ Şu An",
      setEndPlayhead: "Şu An ]",
      swapTitle: "Gerçek Anlardan Değiştir",
      analyzeVideoBtn: "Videoyu Analiz Et (Ses + Hareket + Konuşma)",
      analyzingVideo: "Analiz ediliyor...",
      reanalyzeBtn: "Analizi Yenile",
      analysisReady: "Analiz hazır",
      analysisNoMoments: "Bu kategoride an bulunamadı.",
      analysisLowMotion: "Durağan",
      analysisModelLabel: "Model",
      momentKinds: {
        all: "Tümü",
        comedy: "Komik",
        action: "Aksiyon",
        reaction: "Reaksiyon",
        story: "Hikâye"
      },
      watchMoment: "İzle",
      swapMoment: "Değiştir",
      swappedToast: "Kesit seçilen gerçek an ile değiştirildi.",
      qcTitle: "Kalite Kontrol (AI'sız QC)",
      qcLintTitle: "Kurgu Kontrolü (Lint)",
      qcLintPass: "Kurgu temiz",
      qcRunBtn: "AI'sız Kalite Kontrolü Çalıştır",
      qcRunning: "Kontrol ediliyor...",
      qcPass: "Geçti",
      qcWarn: "Uyarı",
      qcFail: "Sorun",
      qcNoIssues: "Teknik sorun tespit edilmedi.",
      qcNotRun: "Henüz medya kalite kontrolü çalıştırılmadı."
    },
    revision: {
      cardTitle: "Videoyu Düzenle · Yeni Versiyon",
      shortCardTitle: "Short'u Düzenle · Yeni Versiyon",
      targetVideo: "Video",
      targetShort: "Short",
      originalLabel: "Orijinal",
      activeBadge: "Aktif",
      notePlaceholder: "Ne değişsin?",
      markTimestamp: "Şu Anı İşaretle",
      createButton: "Yeni Versiyon Oluştur",
      creating: "Oluşturuluyor...",
      historyTitle: "Versiyon Geçmişi",
      emptyHistory: "İlk düzenlemede mevcut hal otomatik v1 olarak saklanır.",
      switchSuccess: "Versiyon değiştirildi.",
      deleteTitle: "Versiyonu sil",
      clearTimestamp: "Zaman damgasını kaldır",
      presets: {
        tighter_hook: "Daha Sıkı Kanca",
        faster_pace: "Hızlı Tempo",
        add_captions: "Altyazı Vurgusu",
        punchier_audio: "Ses Dengele",
        reframe_9_16: "9:16 Odakla"
      }
    },
    step3: {
      title: "YouTube Başlık & Kapak",
      subtitle: "AI destekli başlık seçenekleri, açıklama, oynatma listeleri ve kapak önizlemesi.",
      tabs: {
        copy: "Başlık & Açıklama",
        visuals: "Kapak & Listeler",
        settings: "Etiket & Ayarlar"
      },
      regenerateAll: "Tümünü AI ile Yenile",
      regenerating: "AI Üretiyor...",
      videoTitle: "Video Başlığı",
      videoTitlePlaceholder: "Dikkat çekici bir YouTube başlığı...",
      aiTitlesButton: "AI ile Başlık Üret",
      titleOptionsLabel: "Başlık Seçenekleri",
      titleOptionsHint: "Beğendiğinizi ana başlık yapın",
      alternativeLabel: "Alternatif",
      makeMainTitle: "Ana Başlık Yap",
      activeMainTitle: "Aktif Başlık",
      description: "Açıklama",
      descriptionPlaceholder: "Video özeti, zaman damgaları ve bağlantılar...",
      aiDescButton: "AI ile Açıklamayı Yenile",
      pinnedComment: "Sabit Yorum",
      pinnedCommentPlaceholder: "Yayın sonrası sabitlenecek ilk yorum...",
      copy: "Kopyala",
      copied: "Panoya kopyalandı.",
      angleBracketWarning: "YouTube başlık ve açıklamasında < veya > karakteri kullanılamaz.",
      cleanTags: "Etiketleri Temizle",
      tagsCleaned: "Etiketler temizlendi.",
      byteUnit: "byte",
      tagsOverLimit: "500 byte sınırı aşıldı",
      descOverLimit: "5000 byte sınırı aşıldı",
      category: "Kategori",
      defaultLanguage: "Video Dili",
      madeForKids: "Çocuklara Özel",
      madeForKidsHint: "COPPA uyumu: İçerik çocuklara yönelik mi?",
      containsSyntheticMedia: "Yapay / Değiştirilmiş Medya",
      containsSyntheticMediaHint: "Gerçekçi AI ses/görüntü içeriyorsa işaretleyin.",
      relatedVideo: "İlgili Video / Bölüm",
      relatedVideoNone: "İlgili proje seçin (opsiyonel)",
      relatedVideoCustomId: "Özel YouTube Video ID",
      relatedVideoCopyTitle: "Başlığı Kopyala",
      tags: "Etiketler",
      tagsPlaceholder: "Etiket ekle (Enter)",
      addTag: "Ekle",
      shortsToggle: "YouTube Shorts (#Shorts)",
      shortsHint: "Dikey Shorts akışına uygun olarak işaretle.",
      privacy: "Görünürlük",
      privacyPrivate: "Gizli",
      privacyUnlisted: "Liste Dışı",
      privacyPublic: "Herkese Açık",
      privacyScheduled: "Zamanlanmış",
      scheduleAt: "Yayın Tarihi",
      playlistsTitle: "YouTube Oynatma Listeleri",
      playlistsSearchPlaceholder: "Liste ara...",
      playlistsSelected: "seçili",
      playlistsMaxHint: "En fazla 10 oynatma listesi seçebilirsiniz.",
      playlistsEmpty: "Bu kanalda oynatma listesi yok.",
      playlistsLoading: "Listeler yükleniyor...",
      playlistsNoChannel: "Oynatma listeleri için bir YouTube kanalı bağlayın veya seçin.",
      newPlaylistPlaceholder: "Yeni liste adı...",
      addPlaylist: "Ekle",
      playlistAdded: "Oynatma listesi oluşturuldu.",
      thumbnailTitle: "Kapak Görseli",
      thumbnailBriefPlaceholder: "Kapak vurgusu (opsiyonel)...",
      aiThumbnailButton: "AI ile Yeni Kapak Oluştur",
      uploadThumbnail: "Görsel Yükle",
      captureFrame: "Oynatıcıdan Kare Al",
      captureFrameNoMedia: "Kare almak için önce bir medya seçin.",
      thumbnailUploaded: "Özel kapak yüklendi.",
      frameCaptured: "Oynatıcı karesi kapak olarak eklendi.",
      thumbnailTooLarge: "Görsel boyutu 4 MB sınırını aşıyor.",
      frameLabel: "Video Karesi",
      aiCoverBadge: "AI Kapak",
      videoFrameBadge: "Video Karesi",
      composerTitle: "Kare Üstüne Kapak Başlığı Tasarla",
      composerHeadlineLabel: "Kapak Yazısı",
      composerHeadlinePlaceholder: "Örn: MUTFAK ALEV ALDI!",
      composerSuggest: "Başlıktan Öner",
      composerBadgeLabel: "Üst Rozet (Opsiyonel)",
      composerBadgePlaceholder: "Örn: YENİ BÖLÜM",
      composerPositionLabel: "Konum",
      composerPositions: {
        bottom: "Alt",
        center: "Orta",
        top: "Üst"
      },
      composerStyleLabel: "Stil",
      composerStyles: {
        crimson: "Crimson",
        gold: "Altın",
        clean: "Temiz"
      },
      composerApply: "Başlığı Kareye Uygula",
      composerApplying: "Uygulanıyor...",
      composerApplied: "Kapak başlığı kareye uygulandı!",
      composerHint: "Stil değiştirdiğinizde yazı her zaman orijinal temiz kareye uygulanır.",
      composerEmptyHeadline: "Önce bir kapak yazısı girin.",
      composerNoBase: "Önce bir kare veya kapak seçin.",
      previewTitle: "Canlı YouTube Önizleme",
      previewChannelFallback: "YouTube Kanalınız",
      previewJustNow: "Az önce",
      approvalTitle: "Paket Hazır",
      approvalHint: "Başlık, açıklama ve görünürlük ayarları kaydedildiğinde yayın adımında kullanılır.",
      savePackage: "Paketi Kaydet",
      goPublish: "Yayınlamaya Geç",
      aiQueued: "AI paket üretimi kuyruğa alındı.",
      channelDefaultsTitle: "Kanal Varsayılan Ayarları",
      channelDefaultsHint: "Kategori, dil, görünürlük, çocuk/AI ve etiket ayarlarını bu kanaldaki tüm yeni videolara otomatik uygula.",
      channelDefaultsAutoSave: "Paketi kaydederken bu ayarları kanalın varsayılanı olarak sakla",
      channelDefaultsSaveBtn: "Kanal Varsayılanı Yap",
      channelDefaultsApplyBtn: "Kanal Varsayılanlarını Uygula",
      channelDefaultsSaved: "Kanal varsayılan ayarları kaydedildi; yeni videolara otomatik uygulanacak.",
      channelDefaultsApplied: "Kanal varsayılan ayarları bu videoya uygulandı.",
      thumbnailLimitHint: "YouTube kapak sınırı: maks. 2 MB (AI ve yüklenen görseller otomatik optimize edilir)"
    },
    step4: {
      title: "Onayla & Yayınla",
      subtitle: "Açık insan onayı olmadan YouTube'a hiçbir video yüklenmez.",
      rendersTitle: "Render Edilmiş Çıktılar",
      noRenders: "Henüz render alınmış MP4 çıktısı yok.",
      goRender: "Stüdyo'da Render Al",
      channelCardTitle: "Hedef Kanal & İzin Kontrolü",
      permissionCheck: "Yükleme İzinleri",
      approvalLabel: "Başlık, açıklama, seçili çıktı ve görünürlük ayarlarını kontrol ettim; YouTube'a yüklenmesini onaylıyorum.",
      publishButton: "YouTube'a Yükle",
      publishing: "Yükleniyor...",
      receiptsTitle: "Canlı İş & Yayın Geçmişi",
      noReceipts: "Henüz yayın kaydı yok.",
      noChannelWarning: "Yayınlamak için önce Kanal Merkezi'nden bir YouTube kanalı bağlayın.",
      selectRenderWarning: "En az bir MP4 çıktısı seçin.",
      pinnedCommentTitle: "Sabit Yorum",
      deleteExport: "Çıktıyı Sil",
      deleteExportConfirm: "Bu üretilen video dosyası diskten ve yayın listenden kalıcı olarak silinecek. Devam edilsin mi?",
      exportDeleted: "Üretilen video diskten ve listeden silindi.",
      fileMissing: "Dosya bulunamadı",
      fileMissingHint: "Bu çıktının video dosyası diskte bulunamadı; kaydı silebilirsin.",
      checkChannelButton: "Oturumu Yenile",
      reconnectChannelButton: "Yeniden Bağla",
      channelExpiredNotice: "Bu kanalın YouTube oturumu süresi doldu. Önce Oturumu Yenile'yi dene veya Yeniden Bağla ile tekrar giriş yap.",
      channelDisconnectedNotice: "Canlı yükleme için geçerli bir YouTube bağlantısı gerekli. Kanalı yeniden bağla.",
      uploadStarted: "YouTube yüklemesi başlatıldı...",
      uploadingProgress: "Yükleniyor",
      openOnYouTube: "YouTube'da Aç",
      openInStudio: "YouTube Studio",
      jobCompleted: "Yüklendi",
      jobFailed: "Başarısız",
      jobQueued: "Sırada",
      jobRunning: "Çalışıyor",
      uploadWarnings: "Uyarı",
      packageSummaryTitle: "Yayınlanacak Paket Özeti",
      packageSummaryEdit: "3. Adımda Düzenle",
      packageUnsavedWarning: "3. adımda kaydedilmemiş değişikliklerin var. Yüklemeden önce paketi kaydet.",
      packageSaveNow: "Paketi Şimdi Kaydet",
      packageNoTitle: "Başlık girilmedi",
      packageNoDescription: "Açıklama girilmedi",
      packageNoPlaylists: "Oynatma listesi seçilmedi",
      packageThumbReady: "Kapak hazır",
      packageNoThumb: "Kapak seçilmedi",
      visibilityTitle: "Yayın Görünürlüğü & Zamanlama",
      visibilityPrivateDesc: "Yalnızca sen ve seçtiğin kişiler görebilir.",
      visibilityUnlistedDesc: "Bağlantıya sahip herkes izleyebilir.",
      visibilityPublicDesc: "Herkes videoyu hemen izleyebilir.",
      visibilityScheduledDesc: "Seçtiğin tarih ve saatte otomatik yayınlanır.",
      scheduleTimeLabel: "Yayın Tarihi ve Saati",
      scheduleFutureRequired: "Zamanlı yayın için gelecekte bir tarih ve saat seçmelisin.",
      scheduleQuickTomorrow: "Yarın 19:00",
      scheduleQuickPlus2h: "+2 Saat"
    }
  },
  settings: {
    title: "Ayarlar",
    subtitle: "Çalışma klasörü, görünüm, YouTube OAuth ve medya motoru.",
    workspaceSection: "Çalışma Klasörü",
    workspacePathLabel: "Aktif Konum",
    workspaceChange: "Klasörü Değiştir",
    importModeLabel: "Varsayılan İçe Aktarma Modu",
    appearanceSection: "Görünüm ve Dil",
    themeLabel: "Tema",
    themeDark: "Koyu",
    themeLight: "Açık",
    themeSystem: "Sistem",
    languageLabel: "Dil",
    oauthSection: "YouTube OAuth İstemcisi",
    oauthDesc: "Kendi Google Cloud Desktop OAuth JSON dosyanızı yerel kasaya kaydedin.",
    mediaEngineSection: "Medya Motoru",
    mediaEngineDesc: "FFmpeg, FFprobe ve Whisper sistem durumu.",
    audioSection: "OBS / Ses Profili",
    audioProfileLabel: "Ses Kanalı Profili",
    audioProfileHint: "Çok kanallı OBS kayıtlarında stem'leri çift karışım olmadan 48 kHz broadcast-safe işler.",
    audioProfiles: {
      auto: "Otomatik Algıla",
      single: "Tek Kanal (Standart)",
      obs_game_discord_mic: "OBS 4-Kanal: Oyun / Discord / Mik",
      obs_discord_game_mic: "OBS 4-Kanal: Discord / Oyun / Mik"
    },
    available: "Hazır",
    notFound: "Bulunamadı",
    installedSystem: "Kurulu (Sistem)",
    installedManaged: "Kurulu (Yönetilen)",
    installTool: "Kur",
    installMissingTools: "Eksikleri Kur",
    installingTool: "Kuruluyor...",
    toolInstallQueued: "Araç kurulumu kuyruğa alındı.",
    toolInstallDone: "Medya araçları güncellendi.",
    whisperModelLabel: "Whisper Konuşma Modeli",
    whisperModelInstalled: "Kurulu",
    whisperModelDownload: "Modeli İndir",
    whisperModels: {
      "large-v3-turbo-q5_0": { name: "Large v3 Turbo", hint: "Önerilen · En İyi Türkçe · ~574 MB" },
      small: { name: "Small", hint: "Dengeli · ~488 MB" },
      base: { name: "Base", hint: "Hızlı · ~148 MB" }
    },
    advancedSection: "Gelişmiş AI Sağlayıcı",
    advancedHint: "Varsayılan: Otomatik (CLI / Yerel Motor)",
    aiProviderLabel: "Tercih Edilen Sağlayıcı",
    aiProviderAuto: "Otomatik (Önerilen)",
    updatesSection: "Uygulama & Otomatik Güncelleme",
    updatesDesc: "Yeni sürümleri arka planda indirir ve hazır olduğunda yeniden başlatarak uygular.",
    currentVersion: "Mevcut Sürüm",
    updateCheck: "Güncellemeleri Kontrol Et",
    updateChecking: "Kontrol Ediliyor...",
    updateDownloading: "İndiriliyor...",
    updateInstall: "Yükle ve Yeniden Başlat",
    updateInstalling: "Kuruluyor...",
    updateStatusIdle: "Hazır",
    updateStatusUpToDate: "Güncel",
    updateStatusReady: "Hazır",
    updateStatusDevelopment: "Geliştirme Modu",
    updateStatusPackageManager: "Paket Yöneticisi",
    updateStatusError: "Hata",
    updateErrorDownload: "Güncelleme paketi indirilemedi.",
    updateErrorInstall: "Güncelleme kurulamadı.",
    updateErrorBusy: "Başka bir güncelleme işlemi devam ediyor.",
    updateErrorGeneric: "Güncelleme kontrol edilemedi.",
    updatePillTitle: "Yeni sürüm kurulum için hazır",
    updateModeLabel: "Güncelleme Davranışı",
    updateModeNotify: "Kurmadan Önce Bildir",
    updateModeAuto: "Otomatik Kur",
    updateModeManual: "Elle Kontrol",
    updatePreviewButton: "Bildirimi Önizle",
    updatePopoverTitle: "Güncelleme Hazır",
    updatePopoverDesc: "Yeni sürüm arka planda indirildi. Uygulamayı yeniden başlatarak hemen geçiş yapabilirsiniz.",
    updatePopoverPreviewBadge: "Önizleme Bildirimi",
    updatePopoverPreviewDesc: "Bir güncelleme hazır olduğunda ayarlar simgesinin altında bu şekilde bildirim gösterilir.",
    updatePopoverInstallNow: "Şimdi Yükle & Yeniden Başlat",
    updatePopoverLater: "Daha Sonra",
    saved: "Ayarlar kaydedildi."
  },
  shortsStudio: {
    title: "Shorts Stüdyosu (Çoklu Üretim & Efekt)",
    tabGenerate: "Shorts Üret",
    tabManage: "Taslaklar & Düzenle",
    presetLabel: "Shorts Tarzı",
    presets: {
      auto: "Otomatik",
      komedi: "Komedi & Mizah",
      komik_aksiyon: "Komik Aksiyon",
      olay_arki: "Mini Hikâye",
      ani_hata: "Ani Hata / Fail",
      tepki: "Büyük Tepkiler"
    },
    trackingTargetLabel: "Karakter / Nesne Takibi (AI)",
    trackingTargetPlaceholder: "Ör: kırmızı şapkalı aşçı, pembe karakter, sağdaki oyuncu...",
    trackNowButton: "AI ile Takip Et",
    trackingActive: "Takip noktaları hazır",
    clickStageHint: "İpucu: Önizleme ekranında karakterin üstüne tıklayarak odak noktasını doğrudan seçebilirsin.",
    safeZoneToggle: "YouTube Güvenli Alan",
    manualControlsToggle: "Manuel İnce Ayar (Zamanlama, Kadraj, Efektler)",
    countLabel: "Kaç Shorts Üretilsin?",
    generateButton: "Shorts Üret",
    generating: "Shorts adayları üretiliyor...",
    replaceExisting: "Önceki taslakları temizle",
    goalPlaceholder: "Opsiyonel yönlendirme (ör. komik panik anları, arkadaş atışmaları...)",
    framingLabel: "9:16 Kadraj Modu",
    framing: {
      blur_bg: "Tam Oyun + Bulanık",
      roomy_crop: "Yan Kırp + Bulanık (4:3)",
      action_crop: "Dikey Kutu + Bulanık",
      smart_follow: "Akıllı Takip",
      center_crop: "9:16 Tam Kırp",
      full_fit: "Tam Sığdır",
      split_zoom: "Bölünmüş Ekran"
    },
    framingHints: {
      blur_bg: "Oyunun tamamını net gösterir, üst ve alt boşluğu bulanık arka planla doldurur.",
      roomy_crop: "Yanlardan dengeli kırpar, tam ekranı kaplamaz; üstte kanca ve altta karaoke altyazı için temiz alan bırakır.",
      action_crop: "Aksiyonu 9:10 dikey kutuda öne çıkarır, üst ve altta bulanık arka plan korur.",
      smart_follow: "Hareketin ve aksiyonun olduğu bölgeyi dikey kadrajda otomatik takip eder.",
      center_crop: "Ekranın merkezini tam 9:16 dolduracak şekilde keskin biçimde kırpar.",
      full_fit: "Tüm 16:9 görüntüyü kırpmadan siyah zemin içinde orijinal haliyle sığdırır.",
      split_zoom: "Üstte yakın aksiyon/tepki, altta tam oyun görünümüyle bölünmüş düzen oluşturur."
    },
    zoomStyleLabel: "Zoom Stili",
    zoomStyles: {
      off: "Kapalı",
      punch: "Sert Punch",
      dramatic: "Dramatik",
      smooth_hold: "Yumuşak Tut",
      crash: "Komedi Crash"
    },
    zoomStrengthLabel: "Zoom Gücü",
    zoomHoldLabel: "Tutma Süresi",
    zoomAtLabel: "Zoom Anı",
    zoomFocusLabel: "Odak Noktası (X / Y)",
    setCurrentTime: "Şu An",
    clearZoomPoint: "Otomatik",
    sfxLabel: "Ses Efektleri (SFX)",
    sfxLevels: {
      off: "Kapalı",
      subtle: "Hafif",
      punchy: "Güçlü"
    },
    captionsLabel: "Altyazı",
    animatedCaptions: "Karaoke Kelime Vurgusu",
    autoReplay: "Kritik An Tekrarı",
    editorTitle: "Seçili Short & Efekt Düzenleyici",
    saveShort: "Değişiklikleri Kaydet",
    renderOne: "Bu Short'u Render Al",
    batchRender: "Seçilileri Toplu Render Al",
    selectAll: "Tümünü Seç",
    previewShort: "Önizle",
    deleteShort: "Sil",
    aiReviseTitle: "AI ile Short & Efekt Düzelt",
    aiRevisePlaceholder: "Ör: 2 sn erken başlat, bulanık arka plan yap, zoom'u sertleştir, güçlü SFX ekle...",
    aiReviseButton: "AI ile Düzelt",
    aiTuneBlueprintTitle: "AI ile Blueprint'i Düzenle",
    aiTuneBlueprintPlaceholder: "Ör: 5 Shorts üret, tam oyun bulanık kadraj, komedi crash zoom ve güçlü SFX kullan...",
    aiTuneBlueprintButton: "AI ile Uygula",
    emptyDrafts: "Henüz çoklu Shorts taslağı yok. Yukarıdan adet seçip üret!",
    status: {
      draft: "Taslak",
      rendering: "Render Ediliyor",
      ready: "Hazır",
      failed: "Hata"
    }
  },
  errors: {
    bootstrapFailed: "Yerel API bağlantısı başlatılamadı.",
    retry: "Tekrar Dene",
    generic: "Beklenmeyen bir hata oluştu."
  }
};

const en: Dictionary = {
  appName: "AtrisShare",
  nav: {
    channels: "Channels",
    drafts: "Drafts",
    settings: "Settings",
    queue: "Queue",
    commandHint: "Commands"
  },
  commandPalette: {
    title: "Command Palette",
    placeholder: "Search commands or screens...",
    empty: "No matching commands found.",
    groupNavigation: "Navigation",
    groupStudio: "Studio Steps",
    groupActions: "Quick Actions",
    goHub: "Go to Channel Hub",
    goDrafts: "Go to Drafts",
    openQueue: "Open Smart Queue",
    openSettings: "Open Settings",
    toggleTheme: "Toggle Dark / Light Theme",
    toggleLanguage: "Toggle Language (TR / EN)",
    shortcutHint: "↑↓ Navigate · Enter Select · Esc Close"
  },
  aiSelector: {
    buttonPrefix: "AI",
    tooltip: "Select AI Provider & Model",
    title: "AI Engine & Model",
    subtitle: "Applies globally across all screens",
    installed: "Installed",
    notInstalled: "Not Installed",
    defaultModel: "Default",
    modelsLabel: "Select Model",
    refresh: "Refresh",
    autoLabel: "Auto",
    localLabel: "Local Engine",
    emptyModels: "No extra models detected; default will be used.",
    searchPlaceholder: "Search models...",
    noSearchMatch: "No matching models found.",
    customModelPlaceholder: "Custom model ID...",
    applyCustomModel: "Apply",
    saved: "AI selection updated."
  },
  titlebar: {
    themeDark: "Dark Theme",
    themeLight: "Light Theme",
    minimize: "Minimize",
    maximize: "Maximize",
    close: "Close"
  },
  status: {
    connected: "Connected",
    expired: "Expired",
    missing_permissions: "Missing Perms",
    disconnected: "Disconnected",
    localWorkspace: "Local Space",
    loading: "Loading...",
    saving: "Saving...",
    ready: "Ready",
    draft: "draft",
    approved: "approved",
    queued: "Queued",
    running: "Running",
    completed: "Completed",
    failed: "Failed",
    cancelled: "Cancelled",
    published: "Published",
    rendering: "Rendering"
  },
  permissions: {
    read: "Read",
    analytics: "Analytics",
    upload: "Upload",
    thumbnails: "Thumbnails"
  },
  format: {
    shorts: "Shorts 9:16",
    shortsDesc: "Vertical high-retention short videos",
    long: "Long 16:9",
    longDesc: "Horizontal long-form YouTube video",
    montage: "Montage",
    montageDesc: "Dynamic highlight compilation"
  },
  pace: {
    fast: "Fast",
    balanced: "Balanced",
    story: "Story"
  },
  importMode: {
    copy: "Copy",
    move: "Move",
    copyHint: "Originals stay put and are copied to your workspace.",
    moveHint: "Files are moved directly into your workspace."
  },
  hub: {
    title: "Multi-YouTube Channel Hub",
    subtitle: "Organize multiple channels in dedicated workspaces and jump straight into full-screen editing.",
    createLocalChannel: "Create Channel Space",
    connectYouTube: "Connect YouTube",
    oauthSetup: "OAuth Setup",
    clientConfigured: "OAuth Ready",
    clientMissing: "OAuth Required",
    workspaceLabel: "Workspace Folder",
    changeFolder: "Change Folder",
    subscribers: "Subscribers",
    videos: "Videos",
    draftsCount: "drafts",
    lastChecked: "Last checked",
    checkConnection: "Check",
    reconnectButton: "Reconnect",
    expiredHint: "Session expired. Reconnecting preserves all your projects and blueprints.",
    missingPermissionsHint: "Some YouTube permissions are missing. Reconnect to update permissions.",
    disconnectChannel: "Disconnect",
    deleteChannel: "Delete Channel",
    enterStudio: "Enter Studio",
    emptyTitle: "Create your first channel space or connect YouTube",
    emptyDesc: "You can organize drafts under local channel spaces right now and link Google OAuth anytime.",
    onboardingBadge: "First Run",
    onboardingTitle: "Welcome to AtrisShare Studio",
    onboardingDesc: "Set up your workspace in a few quick steps, connect your YouTube channel, or start immediately with a local space.",
    onboardingStep1Title: "1. Choose Workspace Folder",
    onboardingStep1Desc: "Pick the local folder for your raw clips and rendered exports.",
    onboardingStep2Title: "2. Connect YouTube Channel",
    onboardingStep2Desc: "Link Google OAuth or create a local channel space right away.",
    onboardingStep3Title: "3. Drop Video & Create AI Shorts",
    onboardingStep3Desc: "Drop a video and let AI prepare cuts, titles, and thumbnails.",
    onboardingOAuthBtn: "OAuth Setup Wizard",
    onboardingLocalBtn: "Create Local Channel Space",
    onboardingFolderBtn: "Change Folder",
    generalDrafts: "General Drafts",
    generalDraftsDesc: "All unassigned videos and project drafts",
    localModalTitle: "Create Channel Space",
    localModalDesc: "Name a workspace for this YouTube channel. You can bind OAuth credentials later.",
    channelNameLabel: "Channel Name",
    channelNamePlaceholder: "e.g. Oynexa Gaming",
    channelHandleLabel: "Handle (Optional)",
    channelHandlePlaceholder: "@oynexagaming",
    createButton: "Create Space",
    cancel: "Cancel",
    channelCreated: "Channel workspace created."
  },
  drafts: {
    backToChannels: "Channels",
    tabs: {
      drafts: "Drafts",
      blueprints: "Blueprints",
      analytics: "Channel & Analytics"
    },
    filters: {
      all: "All",
      drafts: "Drafts",
      ready: "Ready"
    },
    dropzoneTitle: "Drop or Pick Video → New Draft",
    dropzoneSubtitle: "Dropped videos instantly create a new draft under this channel.",
    dropzoneHint: "MP4, MOV, MKV, WEBM",
    pickVideos: "Pick Files",
    newDraft: "Blank Draft",
    emptyTitle: "No drafts in this channel yet",
    emptyDesc: "Drop a video above or start with a Blank Draft.",
    clips: "clips",
    segments: "cuts",
    exports: "exports",
    openStudio: "Open in Studio",
    deleteDraft: "Delete",
    confirmDeleteDraft: "Delete this draft and its local segment data?",
    unassigned: "General Drafts"
  },
  oauth: {
    title: "YouTube OAuth Setup Wizard",
    description: "AtrisShare is open-source and local-first. Connect your own Google Cloud Desktop OAuth client in 3 quick steps.",
    step1Pill: "1. Google Cloud",
    step2Pill: "2. Desktop Client",
    step3Pill: "3. Upload JSON & Connect",
    step1: "1. Enable YouTube Data API v3 in Google Cloud Console.",
    step1Heading: "Enable Google Cloud APIs",
    step1Hint: "Open the API Library and enable both services below. Click a chip to copy its exact name.",
    openCloudLibrary: "Open Google Cloud API Library",
    enableApisLabel: "APIs to Enable",
    copyApi: "Copy",
    copiedApi: "Copied",
    step2: "2. Create a Desktop App OAuth 2.0 Client ID and download JSON.",
    step2Heading: "Create a Desktop OAuth 2.0 Client",
    step2Hint: "From the Credentials page, create a Desktop app client ID and download the JSON file.",
    openCloudCredentials: "Open Credentials Page",
    step2Bullet1: "Click Create Credentials → OAuth client ID.",
    step2Bullet2: "Select Application type: Desktop app.",
    step2Bullet3: "Download the generated .json credentials file.",
    step3: "3. Upload or paste the JSON below (stored locally in DPAPI vault).",
    step3Heading: "Upload JSON & Connect",
    dropJsonTitle: "Drop your client_secret_*.json file here",
    dropJsonHint: "or click to browse (stored locally in your DPAPI vault)",
    uploadJson: "Select JSON File",
    pasteLabel: "or Paste JSON Contents",
    pastePlaceholder: "{\"installed\":{\"client_id\":\"...\",\"client_secret\":\"...\"}}",
    jsonValidBadge: "Valid Desktop OAuth JSON",
    jsonInvalidBadge: "Invalid JSON syntax",
    jsonMissingClientId: "Missing installed.client_id field",
    backButton: "Back",
    nextButton: "Continue",
    saveButton: "Save Securely",
    saveAndConnectButton: "Save & Connect YouTube →",
    saving: "Saving...",
    cancel: "Cancel",
    invalidJson: "Enter a valid Google Desktop OAuth JSON payload (installed.client_id required).",
    saved: "OAuth client saved to local vault.",
    connectWindowOpened: "Authorization window opened in browser.",
    connectedToast: "YouTube channel connected"
  },
  dropOverlay: {
    title: "Drop Videos Here",
    subtitle: "Files will be imported into your workspace automatically.",
    hint: "MP4 · MOV · MKV · WEBM · AVI · M4V"
  },
  importProgress: {
    copying: "Copying to workspace...",
    analyzing: "Preparing thumbnail & media analysis...",
    done: "Import complete.",
    filesLabel: "files"
  },
  analytics: {
    title: "Channel Performance & Analytics",
    subtitle: "Automatically optimize Short duration, pacing, and keywords from real YouTube data.",
    syncButton: "Sync from YouTube",
    syncing: "Syncing...",
    syncQueued: "Channel analytics sync queued.",
    syncComplete: "Channel analytics updated.",
    lastSynced: "Last synced",
    neverSynced: "Never synced",
    localChannelNotice: "This is a local channel space. Connect a YouTube channel via OAuth to pull live analytics.",
    kpiTotalViews: "Total Views",
    kpiAvgRetention: "Avg. Retention %",
    kpiAvgEngagement: "Engagement %",
    kpiShortsVsLong: "Shorts vs Long Avg.",
    kpiShortsShort: "Shorts",
    kpiLongShort: "Video",
    strategyTitle: "Dynamic AI Shorts Strategy",
    strategyBadge: "Data-Driven",
    optimalDuration: "Optimal Short Duration",
    recommendedPace: "Recommended Pacing",
    topKeywords: "Top Performing Keywords",
    noKeywords: "Sync your channel to unlock keyword insights.",
    insightsTitle: "Key Takeaways",
    clipCandidatesTitle: "Top Normal Videos to Clip into Shorts",
    clipCandidatesEmpty: "No long-form clip candidates yet.",
    startShortCta: "Start New Short with This Strategy",
    videosTitle: "Published Videos & Shorts",
    filterAll: "All",
    filterShorts: "Shorts",
    filterLongform: "Normal Videos",
    filterUnlistedPrivate: "Unlisted / Private",
    editVideoButton: "Edit",
    privacyPublic: "Public",
    privacyUnlisted: "Unlisted",
    privacyPrivate: "Private",
    privacyScheduled: "Scheduled",
    liveEditorTitle: "Live YouTube Video Editor",
    liveEditorSubtitle: "Update title, thumbnail, description, and visibility directly on YouTube.",
    liveEditorLoading: "Loading live video details from YouTube...",
    liveEditorApproval: "I reviewed the changes and approve updating this video live on YouTube.",
    liveEditorSaveButton: "Update on YouTube",
    liveEditorSaving: "Updating on YouTube...",
    liveEditorSaved: "YouTube video updated successfully!",
    liveEditorAiAll: "AI Refresh",
    liveEditorAiTitles: "AI Titles",
    liveEditorAiDesc: "AI Description",
    liveEditorAiThumb: "AI Thumbnail",
    liveEditorUploadThumb: "Upload Image",
    liveEditorThumbText: "Add Cover Text",
    liveEditorClose: "Close",
    sortViews: "Views",
    sortRetention: "Retention %",
    sortDate: "Date",
    emptyTitle: "No synced videos yet",
    emptyDesc: "Click Sync from YouTube above to pull your recent videos, views, and retention metrics.",
    badgeShort: "Short",
    badgeLongform: "Video",
    badgeHighRetention: "High Retention",
    badgeTopPerformer: "Top",
    viewsLabel: "views",
    retentionLabel: "retention",
    engagementLabel: "engagement",
    subsLabel: "subs",
    secUnit: "s"
  },
  blueprints: {
    title: "Channel Blueprints",
    subtitle: "Define reusable video and Shorts structures, audio/SFX notes, and AI editing rules per channel.",
    noChannelNotice: "Select a YouTube or local channel space first to manage Blueprints.",
    filterAll: "All",
    filterVideo: "Video Blueprint",
    filterShort: "Shorts Blueprint",
    newButton: "+ New Blueprint",
    aiBarLabel: "Design Blueprint with AI",
    aiGoalPlaceholder: "e.g. High-retention gaming episode with a 20s cold open and punchy music transitions...",
    aiGenerateButton: "Generate with AI",
    aiGenerating: "Designing...",
    aiThinkingBanner: "AI (CLI) is analyzing and designing your Blueprint...",
    aiGeneratedToast: "AI created a Blueprint using channel analytics.",
    emptyTitle: "No Blueprints match this filter",
    emptyDesc: "Create a Blueprint manually or let AI design one tailored to your channel analytics.",
    kindVideo: "Video",
    kindShort: "Short",
    defaultBadge: "Default",
    splitModes: {
      single: "Single",
      chapters: "Chapters",
      scenes: "Scenes"
    },
    blockTypes: {
      cold_open: "Cold Open",
      intro: "Intro",
      chapter: "Chapters",
      effects_audio: "Effects / Audio",
      outro: "Outro",
      custom: "Custom"
    },
    durationMin: "min",
    durationSec: "s",
    assetAttached: "File Attached",
    edit: "Edit",
    delete: "Delete",
    confirmDelete: "Delete this Blueprint?",
    createdToast: "Blueprint created.",
    updatedToast: "Blueprint updated.",
    deletedToast: "Blueprint deleted.",
    editor: {
      createTitle: "Create Blueprint",
      editTitle: "Edit Blueprint",
      nameLabel: "Blueprint Name",
      namePlaceholder: "e.g. Cold-Open Episode (25 min)",
      kindLabel: "Format Kind",
      durationLabel: "Target Duration (sec)",
      splitModeLabel: "Split Mode",
      structureTitle: "Structure Flow Blocks",
      addBlock: "Add Block",
      blockType: "Block Type",
      blockTitle: "Title",
      blockDuration: "Duration (s)",
      blockInstructions: "AI Instructions / Notes",
      blockAssetPath: "Asset Path (Optional Intro/Outro)",
      pickAsset: "Browse",
      moveUp: "Move up",
      moveDown: "Move down",
      removeBlock: "Remove block",
      audioNotesLabel: "Audio & SFX Notes",
      audioNotesPlaceholder: "Music transitions, ducking, SFX cues...",
      rulesLabel: "AI Rules & Pacing",
      rulesPlaceholder: "Cut rules, hook strategy, sections to avoid...",
      defaultToggle: "Set as default",
      save: "Save",
      saving: "Saving...",
      cancel: "Cancel",
      nameRequired: "Please enter a Blueprint name."
    }
  },
  queue: {
    title: "Smart Job Queue",
    subtitle: "Parallel scheduler & conflict protection",
    runningTitle: "Running (Parallel)",
    queuedTitle: "Queued",
    recentTitle: "Recent Activity",
    emptyRunning: "No jobs running right now.",
    emptyQueued: "Queue is empty.",
    emptyRecent: "No completed jobs yet.",
    heavyLimitLabel: "Parallel Heavy Job Limit",
    heavyLimitHint: "Concurrent slots for FFmpeg render & AI edit tasks (1–4).",
    reasonResource: "Resource limit",
    reasonConflict: "Project lock",
    heavyBadge: "Heavy",
    lightBadge: "Light",
    cancel: "Cancel",
    retry: "Retry",
    types: {
      ai_generate: "AI Edit",
      render: "MP4 Render",
      publish: "YouTube Publish",
      channel_check: "Channel Check",
      channel_sync: "Channel Sync",
      revise: "New Version",
      package_ai: "AI Package",
      tool_install: "Tool Install"
    }
  },
  studio: {
    backDrafts: "Drafts",
    saved: "Changes saved.",
    saveChanges: "Save",
    steps: {
      1: "1. Media",
      2: "2. Studio & Timeline",
      3: "3. Title & Cover",
      4: "4. Publish"
    },
    layouts: {
      balanced: "Balanced",
      gallery: "Gallery",
      timeline: "Timeline"
    },
    step1: {
      title: "Source Media",
      subtitle: "Add raw clips, then move into the full-screen editing workbench.",
      dropTitle: "Drop videos here",
      dropHint: "MP4, MOV, MKV, WEBM supported",
      pickFiles: "Pick Videos",
      emptyMedia: "No source videos added yet.",
      remove: "Remove",
      goToStudio: "Open Studio"
    },
    step2: {
      shelfVideos: "Videos",
      shelfShorts: "Shorts",
      emptyShelf: "No items",
      noPreviewMedia: "Add a video in 1. Media to preview.",
      frame169: "16:9",
      frame916: "9:16 Shorts",
      playClipLoop: "Loop Active Cut",
      stopLoop: "Stop Loop",
      actionsTitle: "Approve & Actions",
      renderButton: "Render MP4",
      rendering: "Queued Render...",
      goPackage: "Go to Title & Cover",
      aiCardTitle: "AI Shorts & Edit",
      formatLabel: "Format",
      targetClipsLabel: "Target Clips",
      paceLabel: "Pace",
      generateButton: "Generate AI Edit",
      generating: "Queueing...",
      needMediaWarning: "Add at least one video first.",
      tracksTitle: "Timeline & Cuts",
      addSegment: "Add Cut",
      emptySegments: "No cuts yet. Run AI Edit or click + Add Cut.",
      emptyProducedSegments: "This produced video is ready. Generate Shorts on the right or click + Add Cut to trim it.",
      hookScore: "Score",
      start: "In",
      end: "Out",
      included: "Included",
      excluded: "Excluded",
      moveLeft: "Move left",
      moveRight: "Move right",
      deleteSegment: "Delete cut",
      newSegmentDefault: "Cut",
      volume: "Vol",
      roleRaw: "Raw Recording",
      roleProduced: "Produced Video",
      roleShort: "Short",
      deleteMedia: "Delete Media",
      confirmDeleteRawWithProduced: "The raw recording will be deleted while produced videos are preserved. Continue?",
      confirmDeleteProducedCascade: "This video and its {count} linked Short(s) will be deleted together. Continue?",
      confirmDeleteShort: "Delete this Short clip?",
      confirmDeleteRaw: "Delete this raw recording?",
      blueprintLabel: "Blueprint",
      blueprintDefault: "Default / Select blueprint...",
      sourceProducedHint: "Source: {name} → Generate Linked Shorts",
      rawGenerateTitle: "Generate from Raw Footage",
      rawTabLong: "Long Video (16:9)",
      rawTabShorts: "Shorts (9:16)",
      rawNotePlaceholder: "What should this cut focus on?",
      rawCtaLong: "Create Video with AI",
      rawCtaShorts: "Create Shorts with AI",
      rawCtaHint: "Timeline cuts and YouTube title/cover package are prepared together in the background.",
      autoRenderLabel: "Auto-merge MP4 after editing",
      producedShortsTitle: "Create Shorts from This Video (9:16)",
      producedShortsCta: "Create Shorts with AI",
      producedShortsEmptyBp: "Pick a Shorts Blueprint or continue with default",
      noFilteredBlueprints: "No custom Blueprint for this format (using default).",
      assetBadge: "Asset",
      segmentEditorTitle: "Segment & Preview Editor",
      segmentLabel: "Segment Name",
      segmentStart: "Start",
      segmentEnd: "End",
      setStartPlayhead: "[ Now",
      setEndPlayhead: "Now ]",
      swapTitle: "Swap from Real Moments",
      analyzeVideoBtn: "Analyze Video (Audio + Motion + Speech)",
      analyzingVideo: "Analyzing...",
      reanalyzeBtn: "Re-analyze",
      analysisReady: "Analysis ready",
      analysisNoMoments: "No moments found in this category.",
      analysisLowMotion: "Static",
      analysisModelLabel: "Model",
      momentKinds: {
        all: "All",
        comedy: "Comedy",
        action: "Action",
        reaction: "Reaction",
        story: "Story"
      },
      watchMoment: "Watch",
      swapMoment: "Swap",
      swappedToast: "Segment replaced with selected moment.",
      qcTitle: "Quality Control (Non-AI QC)",
      qcLintTitle: "Timeline Lint",
      qcLintPass: "Timeline clean",
      qcRunBtn: "Run Non-AI Quality Check",
      qcRunning: "Checking...",
      qcPass: "Pass",
      qcWarn: "Warn",
      qcFail: "Fail",
      qcNoIssues: "No technical issues detected.",
      qcNotRun: "Media quality check has not been run yet."
    },
    revision: {
      cardTitle: "Edit Video · New Version",
      shortCardTitle: "Edit Short · New Version",
      targetVideo: "Video",
      targetShort: "Short",
      originalLabel: "Original",
      activeBadge: "Active",
      notePlaceholder: "What should change?",
      markTimestamp: "Mark Current Time",
      createButton: "Create New Version",
      creating: "Creating...",
      historyTitle: "Version History",
      emptyHistory: "Your first edit saves the current version as v1 automatically.",
      switchSuccess: "Version switched.",
      deleteTitle: "Delete version",
      clearTimestamp: "Clear timestamp",
      presets: {
        tighter_hook: "Tighter Hook",
        faster_pace: "Faster Pace",
        add_captions: "Caption Boost",
        punchier_audio: "Punchier Audio",
        reframe_9_16: "Reframe 9:16"
      }
    },
    step3: {
      title: "YouTube Title & Cover",
      subtitle: "AI title options, description, playlists, and live card preview.",
      tabs: {
        copy: "Title & Copy",
        visuals: "Cover & Playlists",
        settings: "Tags & Settings"
      },
      regenerateAll: "Regenerate All with AI",
      regenerating: "Generating...",
      videoTitle: "Video Title",
      videoTitlePlaceholder: "Write a compelling YouTube title...",
      aiTitlesButton: "Generate Titles with AI",
      titleOptionsLabel: "Title Options",
      titleOptionsHint: "Promote any option as the main title",
      alternativeLabel: "Option",
      makeMainTitle: "Use as Main Title",
      activeMainTitle: "Active Title",
      description: "Description",
      descriptionPlaceholder: "Summary, timestamps, and links...",
      aiDescButton: "Regenerate Description",
      pinnedComment: "Pinned Comment",
      pinnedCommentPlaceholder: "First comment to pin after publishing...",
      copy: "Copy",
      copied: "Copied to clipboard.",
      angleBracketWarning: "YouTube titles and descriptions cannot contain < or > characters.",
      cleanTags: "Clean Tags",
      tagsCleaned: "Tags cleaned.",
      byteUnit: "byte",
      tagsOverLimit: "500 byte limit exceeded",
      descOverLimit: "5000 byte limit exceeded",
      category: "Category",
      defaultLanguage: "Video Language",
      madeForKids: "Made for Kids",
      madeForKidsHint: "COPPA compliance: Is this video made for kids?",
      containsSyntheticMedia: "Altered / Synthetic Media",
      containsSyntheticMediaHint: "Label if it contains realistic AI audio or visuals.",
      relatedVideo: "Related Video / Episode",
      relatedVideoNone: "Select sibling project (optional)",
      relatedVideoCustomId: "Custom YouTube Video ID",
      relatedVideoCopyTitle: "Copy Title",
      tags: "Tags",
      tagsPlaceholder: "Add tag (Enter)",
      addTag: "Add",
      shortsToggle: "YouTube Shorts (#Shorts)",
      shortsHint: "Mark for vertical Shorts feed.",
      privacy: "Visibility",
      privacyPrivate: "Private",
      privacyUnlisted: "Unlisted",
      privacyPublic: "Public",
      privacyScheduled: "Scheduled",
      scheduleAt: "Publish Date",
      playlistsTitle: "YouTube Playlists",
      playlistsSearchPlaceholder: "Search playlists...",
      playlistsSelected: "selected",
      playlistsMaxHint: "You can select up to 10 playlists.",
      playlistsEmpty: "No playlists found for this channel.",
      playlistsLoading: "Loading playlists...",
      playlistsNoChannel: "Connect or select a YouTube channel to manage playlists.",
      newPlaylistPlaceholder: "New playlist name...",
      addPlaylist: "Add",
      playlistAdded: "Playlist created.",
      thumbnailTitle: "Thumbnail",
      thumbnailBriefPlaceholder: "Thumbnail focus (optional)...",
      aiThumbnailButton: "Generate New Thumbnail",
      uploadThumbnail: "Upload Image",
      captureFrame: "Capture Frame",
      captureFrameNoMedia: "Select a video media first to capture a frame.",
      thumbnailUploaded: "Custom thumbnail uploaded.",
      frameCaptured: "Player frame added as thumbnail.",
      thumbnailTooLarge: "Image exceeds the 4 MB size limit.",
      frameLabel: "Video Frame",
      aiCoverBadge: "AI Cover",
      videoFrameBadge: "Video Frame",
      composerTitle: "Overlay Title on Frame",
      composerHeadlineLabel: "Cover Headline",
      composerHeadlinePlaceholder: "e.g. KITCHEN ON FIRE!",
      composerSuggest: "Suggest from Title",
      composerBadgeLabel: "Top Badge (Optional)",
      composerBadgePlaceholder: "e.g. NEW EPISODE",
      composerPositionLabel: "Position",
      composerPositions: {
        bottom: "Bottom",
        center: "Center",
        top: "Top"
      },
      composerStyleLabel: "Style",
      composerStyles: {
        crimson: "Crimson",
        gold: "Gold",
        clean: "Clean"
      },
      composerApply: "Apply Title to Frame",
      composerApplying: "Applying...",
      composerApplied: "Cover title applied to frame!",
      composerHint: "Re-styling always composes cleanly onto the original frame.",
      composerEmptyHeadline: "Enter a cover headline first.",
      composerNoBase: "Select a frame or thumbnail first.",
      previewTitle: "Live YouTube Preview",
      previewChannelFallback: "Your YouTube Channel",
      previewJustNow: "Just now",
      approvalTitle: "Package Ready",
      approvalHint: "Saved metadata is used when publishing to YouTube.",
      savePackage: "Save Package",
      goPublish: "Go to Publish",
      aiQueued: "AI package generation queued.",
      channelDefaultsTitle: "Channel Default Settings",
      channelDefaultsHint: "Automatically apply category, language, visibility, kids/AI and tag settings to all new videos in this channel.",
      channelDefaultsAutoSave: "Save these settings as channel defaults when saving the package",
      channelDefaultsSaveBtn: "Save as Channel Default",
      channelDefaultsApplyBtn: "Apply Channel Defaults",
      channelDefaultsSaved: "Channel defaults saved; they will apply automatically to new videos.",
      channelDefaultsApplied: "Channel defaults applied to this video.",
      thumbnailLimitHint: "YouTube thumbnail limit: max 2 MB (AI & uploaded images are auto-optimized)"
    },
    step4: {
      title: "Approve & Publish",
      subtitle: "Nothing is uploaded to YouTube without your explicit approval.",
      rendersTitle: "Rendered Exports",
      noRenders: "No rendered MP4 exports yet.",
      goRender: "Render in Studio",
      channelCardTitle: "Target Channel & Permissions",
      permissionCheck: "Upload Permissions",
      approvalLabel: "I reviewed the title, description, selected export, and visibility settings and approve uploading to YouTube.",
      publishButton: "Upload to YouTube",
      publishing: "Uploading...",
      receiptsTitle: "Live Job & Publish History",
      noReceipts: "No publish records yet.",
      noChannelWarning: "Connect a YouTube channel from the Channel Hub first.",
      selectRenderWarning: "Select at least one MP4 export.",
      pinnedCommentTitle: "Pinned Comment",
      deleteExport: "Delete Output",
      deleteExportConfirm: "This rendered video file will be permanently deleted from disk and the publish list. Continue?",
      exportDeleted: "Rendered video deleted from disk and list.",
      fileMissing: "File missing",
      fileMissingHint: "This output's video file is missing on disk; you can delete this entry.",
      checkChannelButton: "Refresh Session",
      reconnectChannelButton: "Reconnect",
      channelExpiredNotice: "This channel's YouTube session expired. Try Refresh Session or sign in again with Reconnect.",
      channelDisconnectedNotice: "A valid YouTube connection is required for live upload. Reconnect the channel.",
      uploadStarted: "YouTube upload started...",
      uploadingProgress: "Uploading",
      openOnYouTube: "Open on YouTube",
      openInStudio: "YouTube Studio",
      jobCompleted: "Uploaded",
      jobFailed: "Failed",
      jobQueued: "Queued",
      jobRunning: "Running",
      uploadWarnings: "Note",
      packageSummaryTitle: "Package Summary to Publish",
      packageSummaryEdit: "Edit in Step 3",
      packageUnsavedWarning: "You have unsaved changes from Step 3. Save the package before uploading.",
      packageSaveNow: "Save Package Now",
      packageNoTitle: "No title set",
      packageNoDescription: "No description set",
      packageNoPlaylists: "No playlist selected",
      packageThumbReady: "Thumbnail ready",
      packageNoThumb: "No thumbnail",
      visibilityTitle: "Visibility & Schedule",
      visibilityPrivateDesc: "Only you and people you choose can watch.",
      visibilityUnlistedDesc: "Anyone with the video link can watch.",
      visibilityPublicDesc: "Everyone can watch your video immediately.",
      visibilityScheduledDesc: "Automatically goes public at your selected date & time.",
      scheduleTimeLabel: "Publish Date & Time",
      scheduleFutureRequired: "Please select a future date and time for scheduled publishing.",
      scheduleQuickTomorrow: "Tomorrow 19:00",
      scheduleQuickPlus2h: "+2 Hours"
    }
  },
  settings: {
    title: "Settings",
    subtitle: "Workspace folder, appearance, YouTube OAuth, and media engine.",
    workspaceSection: "Workspace Folder",
    workspacePathLabel: "Active Location",
    workspaceChange: "Change Folder",
    importModeLabel: "Default Import Mode",
    appearanceSection: "Appearance & Language",
    themeLabel: "Theme",
    themeDark: "Dark",
    themeLight: "Light",
    themeSystem: "System",
    languageLabel: "Language",
    oauthSection: "YouTube OAuth Client",
    oauthDesc: "Store your Google Cloud Desktop OAuth JSON locally.",
    mediaEngineSection: "Media Engine",
    mediaEngineDesc: "FFmpeg, FFprobe, and Whisper availability.",
    audioSection: "OBS / Audio Profile",
    audioProfileLabel: "Audio Track Profile",
    audioProfileHint: "Mixes multi-track OBS stems cleanly at 48 kHz broadcast-safe without double-mixing track 0.",
    audioProfiles: {
      auto: "Auto Detect",
      single: "Single Track (Standard)",
      obs_game_discord_mic: "OBS 4-Track: Game / Discord / Mic",
      obs_discord_game_mic: "OBS 4-Track: Discord / Game / Mic"
    },
    available: "Ready",
    notFound: "Not found",
    installedSystem: "Installed (System)",
    installedManaged: "Installed (Managed)",
    installTool: "Install",
    installMissingTools: "Install Missing",
    installingTool: "Installing...",
    toolInstallQueued: "Tool installation queued.",
    toolInstallDone: "Media tools updated.",
    whisperModelLabel: "Whisper Speech Model",
    whisperModelInstalled: "Installed",
    whisperModelDownload: "Download Model",
    whisperModels: {
      "large-v3-turbo-q5_0": { name: "Large v3 Turbo", hint: "Recommended · Best Turkish · ~574 MB" },
      small: { name: "Small", hint: "Balanced · ~488 MB" },
      base: { name: "Base", hint: "Fast · ~148 MB" }
    },
    advancedSection: "Advanced AI Provider",
    advancedHint: "Default: Auto (CLI / Local Engine)",
    aiProviderLabel: "Preferred Provider",
    aiProviderAuto: "Auto (Recommended)",
    updatesSection: "App & Auto Updates",
    updatesDesc: "Downloads new releases in the background and installs them on restart.",
    currentVersion: "Current Version",
    updateCheck: "Check for Updates",
    updateChecking: "Checking...",
    updateDownloading: "Downloading...",
    updateInstall: "Install & Restart",
    updateInstalling: "Installing...",
    updateStatusIdle: "Idle",
    updateStatusUpToDate: "Up to date",
    updateStatusReady: "Ready",
    updateStatusDevelopment: "Development Mode",
    updateStatusPackageManager: "Package Manager",
    updateStatusError: "Error",
    updateErrorDownload: "Failed to download the update package.",
    updateErrorInstall: "Failed to install the update.",
    updateErrorBusy: "Another update operation is already running.",
    updateErrorGeneric: "Could not check for updates.",
    updatePillTitle: "New version ready to install",
    updateModeLabel: "Update Behavior",
    updateModeNotify: "Notify Before Installing",
    updateModeAuto: "Auto Install",
    updateModeManual: "Manual Check",
    updatePreviewButton: "Preview Notification",
    updatePopoverTitle: "Update Ready",
    updatePopoverDesc: "A new version has been downloaded in the background. Restart now to apply it.",
    updatePopoverPreviewBadge: "Preview Notification",
    updatePopoverPreviewDesc: "When an update is ready, this notification appears directly beneath the Settings icon.",
    updatePopoverInstallNow: "Install Now & Restart",
    updatePopoverLater: "Later",
    saved: "Settings saved."
  },
  shortsStudio: {
    title: "Shorts Studio (Batch & Effects)",
    tabGenerate: "Generate",
    tabManage: "Drafts & Edit",
    presetLabel: "Shorts Style",
    presets: {
      auto: "Auto",
      komedi: "Comedy",
      komik_aksiyon: "Funny Action",
      olay_arki: "Story Arc",
      ani_hata: "Instant Fail",
      tepki: "Big Reactions"
    },
    trackingTargetLabel: "Character / Subject Tracking (AI)",
    trackingTargetPlaceholder: "e.g. red chef, pink character, player on right...",
    trackNowButton: "Track with AI",
    trackingActive: "Tracking waypoints ready",
    clickStageHint: "Tip: Click directly on the character in the preview to pin the focus point.",
    safeZoneToggle: "YouTube Safe Zone",
    manualControlsToggle: "Manual Fine-Tuning (Trim, Framing, FX)",
    countLabel: "How many Shorts?",
    generateButton: "Generate Shorts",
    generating: "Generating Shorts...",
    replaceExisting: "Replace existing drafts",
    goalPlaceholder: "Optional guidance (e.g. funny panic moments, banter...)",
    framingLabel: "9:16 Framing Mode",
    framing: {
      blur_bg: "Full Game + Blur",
      roomy_crop: "Side Crop + Blur (4:3)",
      action_crop: "Action Box + Blur",
      smart_follow: "Smart Follow",
      center_crop: "Center Crop",
      full_fit: "Full Fit",
      split_zoom: "Split Screen"
    },
    framingHints: {
      blur_bg: "Shows the full game frame clearly over a blurred matching background.",
      roomy_crop: "Moderately crops sides without filling full screen; leaves clean space for hooks and karaoke.",
      action_crop: "Highlights action in a 9:10 vertical box over blurred background.",
      smart_follow: "Automatically tracks the main action area inside the vertical frame.",
      center_crop: "Crops the center of the screen tightly to fill the full 9:16 canvas.",
      full_fit: "Fits the entire 16:9 image with no cropping over a clean dark canvas.",
      split_zoom: "Stacks a zoomed action/reaction view above the full gameplay frame."
    },
    zoomStyleLabel: "Zoom Style",
    zoomStyles: {
      off: "Off",
      punch: "Punch",
      dramatic: "Dramatic",
      smooth_hold: "Smooth Hold",
      crash: "Comedy Crash"
    },
    zoomStrengthLabel: "Zoom Strength",
    zoomHoldLabel: "Hold Duration",
    zoomAtLabel: "Zoom Moment",
    zoomFocusLabel: "Focus Point (X / Y)",
    setCurrentTime: "Now",
    clearZoomPoint: "Auto",
    sfxLabel: "Sound Effects (SFX)",
    sfxLevels: {
      off: "Off",
      subtle: "Subtle",
      punchy: "Punchy"
    },
    captionsLabel: "Captions",
    animatedCaptions: "Karaoke Word Highlight",
    autoReplay: "Auto Replay",
    editorTitle: "Selected Short & FX Editor",
    saveShort: "Save Changes",
    renderOne: "Render This Short",
    batchRender: "Batch Render Selected",
    selectAll: "Select All",
    previewShort: "Preview",
    deleteShort: "Delete",
    aiReviseTitle: "Revise Short & FX with AI",
    aiRevisePlaceholder: "e.g. Start 2s earlier, use blurred background, stronger zoom, punchy SFX...",
    aiReviseButton: "Revise with AI",
    aiTuneBlueprintTitle: "Tune Blueprint with AI",
    aiTuneBlueprintPlaceholder: "e.g. Generate 5 Shorts, full-game blur framing, comedy crash zoom, punchy SFX...",
    aiTuneBlueprintButton: "Apply with AI",
    emptyDrafts: "No Short drafts yet. Pick a count above and generate!",
    status: {
      draft: "Draft",
      rendering: "Rendering",
      ready: "Ready",
      failed: "Failed"
    }
  },
  errors: {
    bootstrapFailed: "Failed to connect to local API runtime.",
    retry: "Retry",
    generic: "An unexpected error occurred."
  }
};

export const dictionaries: Record<Language, Dictionary> = { tr, en };
