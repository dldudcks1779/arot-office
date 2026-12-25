package com.ieumoffice.mobile.plugin

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.hardware.display.DisplayManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.util.Size
import android.util.TypedValue
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.OrientationEventListener
import android.view.Surface
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.Preview
import androidx.camera.core.TorchState
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.io.File
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * Full-screen CameraX book scanning Activity (spec section 5).
 *
 * Streams live preview frames directly into the single on-device Rust `scan-engine` via
 * [ScanEngineNative] for real-time page boundary/spine overlays, guidance hints, page-turn
 * auto-capture, automatic single/spread layout classification, and duplicate detection.
 * Each captured original is written atomically straight into the draft's `incoming/` directory
 * alongside a `<stem>.meta.json` sidecar so completed shots survive app termination.
 */
class BookCameraActivity : AppCompatActivity() {
    companion object {
        const val EXTRA_DRAFT_ID = "ieum_book_camera_draft_id"
        const val EXTRA_INCOMING_DIR = "ieum_book_camera_incoming_dir"
        const val EXTRA_INIT_LAYOUT = "ieum_book_camera_init_layout"
        const val EXTRA_INIT_CAPTURE_MODE = "ieum_book_camera_init_capture_mode"
        const val EXTRA_INIT_INTERVAL_SEC = "ieum_book_camera_init_interval_sec"
        const val EXTRA_INIT_FINGER_REMOVAL = "ieum_book_camera_init_finger_removal"
        const val EXTRA_INIT_SPREAD_ORDER = "ieum_book_camera_init_spread_order"

        const val EXTRA_CAPTURED_COUNT = "ieum_book_camera_captured_count"
        const val EXTRA_CANCELLED = "ieum_book_camera_cancelled"

        /** Result code returned when the user chooses [Import from photos] on the permission screen. */
        const val RESULT_IMPORT_PHOTOS = Activity.RESULT_FIRST_USER + 1

        private const val STATE_LAST_FINGERPRINT_JSON = "ieum_book_camera_last_fingerprint"
        private const val ANALYSIS_MIN_INTERVAL_MS = BookCameraTuning.ANALYSIS_MIN_INTERVAL_MS
    }

    private enum class CaptureTrigger {
        MANUAL,
        AUTO_PAGE_TURN,
        AUTO_INTERVAL,
    }

    private enum class ExpandedChoice {
        NONE,
        LAYOUT,
        MODE,
        INTERVAL,
    }

    private lateinit var incomingDir: File
    private lateinit var captureWriter: AtomicCaptureWriter
    private var settings: BookCameraSettingsState = BookCameraSettingsState()

    private val mainHandler = Handler(Looper.getMainLooper())
    private val analysisExecutor: ExecutorService = Executors.newSingleThreadExecutor()
    private val captureExecutor: ExecutorService = Executors.newSingleThreadExecutor()

    private val capturedCount = AtomicInteger(0)
    private val isCapturing = AtomicBoolean(false)
    private val finishRequested = AtomicBoolean(false)
    private val storageBlocked = AtomicBoolean(false)
    @Volatile private var pendingFinishExplicitCancel: Boolean? = null

    private val pageTurnTrigger = PageTurnTrigger()
    @Volatile private var lastFrameStateJson: String? = null
    @Volatile private var latestLiveDetection: LivePreviewResult? = null
    @Volatile private var lastAnalysisMs: Long = 0L
    @Volatile private var lastFingerprintJson: String? = null
    @Volatile private var lastCapturedPreviewFingerprintJson: String? = null

    private var cameraProvider: ProcessCameraProvider? = null
    private var boundCamera: Camera? = null
    private var imageCapture: ImageCapture? = null
    private var imageAnalysis: ImageAnalysis? = null

    private var displayManager: DisplayManager? = null
    private var displayListener: DisplayManager.DisplayListener? = null
    private var orientationListener: OrientationEventListener? = null
    @Volatile private var displayRotation: Int = Surface.ROTATION_0
    @Volatile private var sensorRotation: Int? = null
    @Volatile private var currentTargetRotation: Int = Surface.ROTATION_0

    private var intervalRunning: Boolean = false
    private var intervalPaused: Boolean = false
    private var intervalRemainingSec: Int = BookCameraSettingsState.DEFAULT_INTERVAL_SEC
    private var expandedChoice: ExpandedChoice = ExpandedChoice.NONE
    private var showingPermissionDenied: Boolean = false

    // Root views
    private lateinit var rootFrame: FrameLayout
    private lateinit var cameraContainer: LinearLayout
    private lateinit var permissionContainer: LinearLayout
    private lateinit var topBar: LinearLayout
    private lateinit var bottomDock: LinearLayout

    // Camera UI widgets
    private lateinit var previewContainer: FrameLayout
    private lateinit var previewView: PreviewView
    private lateinit var overlayView: BookCameraOverlayView
    private lateinit var countText: TextView
    private lateinit var doneButton: TextView
    private lateinit var guidancePill: TextView
    private lateinit var alertBanner: LinearLayout
    private lateinit var alertTitleText: TextView
    private lateinit var alertBodyText: TextView

    // Bottom settings & action widgets
    private lateinit var choiceStripScroll: HorizontalScrollView
    private lateinit var choiceStripRow: LinearLayout
    private lateinit var layoutChip: TextView
    private lateinit var modeChip: TextView
    private lateinit var intervalChip: TextView
    private lateinit var fingerChip: TextView
    private lateinit var orderChip: TextView
    private lateinit var flashChip: TextView
    private lateinit var intervalActionButton: TextView
    private lateinit var shutterButton: View

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            showCameraUiAndStart()
        } else {
            showPermissionDeniedUi()
        }
    }

    private val intervalTickRunnable = object : Runnable {
        override fun run() {
            if (!intervalRunning || intervalPaused || storageBlocked.get() || isFinishing) {
                return
            }
            if (intervalRemainingSec <= 1) {
                intervalRemainingSec = settings.intervalSec
                updateGuidanceUi()
                triggerCapture(CaptureTrigger.AUTO_INTERVAL)
                mainHandler.postDelayed(this, 1000L)
            } else {
                intervalRemainingSec -= 1
                updateGuidanceUi()
                mainHandler.postDelayed(this, 1000L)
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        applySystemBarAppearance()

        val incomingPath = intent.getStringExtra(EXTRA_INCOMING_DIR).orEmpty()
        if (incomingPath.isBlank()) {
            setResult(Activity.RESULT_CANCELED)
            finish()
            return
        }
        incomingDir = File(incomingPath)
        captureWriter = AtomicCaptureWriter(incomingDir)
        // Restore committed count from incoming/ so dark-mode or locale recreation never resets to 0.
        capturedCount.set(captureWriter.countCompletedShots())
        lastFingerprintJson = savedInstanceState?.getString(STATE_LAST_FINGERPRINT_JSON)

        val fallback = BookCameraSettingsState(
            layout = BookCameraSettingsState.normalizeLayout(intent.getStringExtra(EXTRA_INIT_LAYOUT)),
            captureMode = BookCameraSettingsState.normalizeCaptureMode(
                intent.getStringExtra(EXTRA_INIT_CAPTURE_MODE),
            ),
            intervalSec = BookCameraSettingsState.normalizeIntervalSec(
                intent.getIntExtra(EXTRA_INIT_INTERVAL_SEC, BookCameraSettingsState.DEFAULT_INTERVAL_SEC),
            ),
            fingerRemoval = intent.getBooleanExtra(EXTRA_INIT_FINGER_REMOVAL, true),
            spreadOrder = BookCameraSettingsState.normalizeSpreadOrder(
                intent.getStringExtra(EXTRA_INIT_SPREAD_ORDER),
            ),
            flash = false,
        )
        settings = BookCameraPrefs.load(this, fallback)
        intervalRemainingSec = settings.intervalSec

        buildViews()
        setContentView(rootFrame)
        applyWindowInsets()
        setupRotationTrackers()
        refreshAllControls()

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    finishWithCaptures(explicitCancel = capturedCount.get() == 0)
                }
            },
        )

        if (hasCameraPermission()) {
            showCameraUiAndStart()
        } else {
            // Show permission screen underneath while the system permission prompt is presented.
            showPermissionDeniedUi()
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        lastFingerprintJson?.let { outState.putString(STATE_LAST_FINGERPRINT_JSON, it) }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applySystemBarAppearance()
        refreshDisplayRotationAndTargets()
    }

    override fun onResume() {
        super.onResume()
        orientationListener?.enable()
        refreshDisplayRotationAndTargets()
        if (showingPermissionDenied && hasCameraPermission()) {
            showCameraUiAndStart()
        } else if (!showingPermissionDenied && boundCamera != null) {
            syncTorchOnResume()
        }
    }

    override fun onPause() {
        super.onPause()
        orientationListener?.disable()
        if (intervalRunning && !intervalPaused) {
            pauseIntervalCapture()
        }
        setTorchEnabled(false, syncUiOnFailure = false)
    }

    override fun onDestroy() {
        stopIntervalCapture()
        teardownRotationTrackers()
        mainHandler.removeCallbacksAndMessages(null)
        setTorchEnabled(false, syncUiOnFailure = false)
        cameraProvider?.unbindAll()
        analysisExecutor.shutdownNow()
        captureExecutor.shutdown()
        super.onDestroy()
    }

    private fun setupRotationTrackers() {
        displayRotation = queryDisplayRotation()
        currentTargetRotation = resolveEffectiveTargetRotation()

        val dm = getSystemService(Context.DISPLAY_SERVICE) as? DisplayManager
        displayManager = dm
        if (dm != null) {
            val listener = object : DisplayManager.DisplayListener {
                override fun onDisplayAdded(displayId: Int) = Unit
                override fun onDisplayRemoved(displayId: Int) = Unit
                override fun onDisplayChanged(displayId: Int) {
                    refreshDisplayRotationAndTargets()
                }
            }
            displayListener = listener
            dm.registerDisplayListener(listener, mainHandler)
        }

        val listener = object : OrientationEventListener(this) {
            override fun onOrientationChanged(orientation: Int) {
                if (orientation == ORIENTATION_UNKNOWN) return
                val mapped = when (orientation) {
                    in 45 until 135 -> Surface.ROTATION_270
                    in 135 until 225 -> Surface.ROTATION_180
                    in 225 until 315 -> Surface.ROTATION_90
                    else -> Surface.ROTATION_0
                }
                if (sensorRotation != mapped) {
                    sensorRotation = mapped
                    updateTargetRotations()
                }
            }
        }
        if (listener.canDetectOrientation()) {
            orientationListener = listener
            listener.enable()
        }
    }

    private fun teardownRotationTrackers() {
        orientationListener?.disable()
        orientationListener = null
        val dm = displayManager
        val listener = displayListener
        if (dm != null && listener != null) {
            dm.unregisterDisplayListener(listener)
        }
        displayListener = null
        displayManager = null
    }

    private fun queryDisplayRotation(): Int {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                display?.rotation ?: Surface.ROTATION_0
            } else {
                @Suppress("DEPRECATION")
                windowManager.defaultDisplay?.rotation ?: Surface.ROTATION_0
            }
        } catch (_: Exception) {
            Surface.ROTATION_0
        }
    }

    private fun isAutoRotateEnabled(): Boolean {
        return try {
            Settings.System.getInt(contentResolver, Settings.System.ACCELEROMETER_ROTATION, 1) != 0
        } catch (_: Exception) {
            true
        }
    }

    private fun resolveEffectiveTargetRotation(): Int {
        // When the display itself is rotated (auto-rotate on, tablet landscape, or explicit user
        // rotation), follow the display. When rotation lock keeps the display at ROTATION_0, follow
        // the physical orientation sensor so landscape book captures are still upright.
        val disp = displayRotation
        if (disp != Surface.ROTATION_0 || isAutoRotateEnabled()) {
            return disp
        }
        return sensorRotation ?: disp
    }

    private fun refreshDisplayRotationAndTargets() {
        val nextDisplay = queryDisplayRotation()
        val displayChanged = nextDisplay != displayRotation
        displayRotation = nextDisplay
        updateTargetRotations(forceOverlayReset = displayChanged)
    }

    private fun updateTargetRotations(forceOverlayReset: Boolean = false) {
        val nextTarget = resolveEffectiveTargetRotation()
        val targetChanged = nextTarget != currentTargetRotation
        currentTargetRotation = nextTarget
        imageCapture?.targetRotation = nextTarget
        imageAnalysis?.targetRotation = nextTarget
        if (targetChanged || forceOverlayReset) {
            lastFrameStateJson = null
            if (::overlayView.isInitialized) {
                overlayView.clearDetection()
            }
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (
            !showingPermissionDenied &&
            (keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN)
        ) {
            if (event?.repeatCount == 0) {
                triggerCapture(CaptureTrigger.MANUAL)
            }
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    private fun hasCameraPermission(): Boolean =
        ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED

    private fun applySystemBarAppearance() {
        val isNight = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.isAppearanceLightStatusBars = !isNight
        controller.isAppearanceLightNavigationBars = !isNight
    }

    private fun applyWindowInsets() {
        val basePadH = dimenPx(R.dimen.ieum_token_space_4)
        val basePadTop = dimenPx(R.dimen.ieum_token_space_2)
        val basePadBottom = dimenPx(R.dimen.ieum_token_space_3)

        ViewCompat.setOnApplyWindowInsetsListener(rootFrame) { _, windowInsets ->
            val insets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            topBar.setPadding(
                basePadH + insets.left,
                basePadTop + insets.top,
                basePadH + insets.right,
                basePadTop,
            )
            bottomDock.setPadding(
                basePadH + insets.left,
                dimenPx(R.dimen.ieum_token_space_2),
                basePadH + insets.right,
                basePadBottom + insets.bottom,
            )
            permissionContainer.setPadding(
                dimenPx(R.dimen.ieum_token_space_6) + insets.left,
                dimenPx(R.dimen.ieum_token_space_4) + insets.top,
                dimenPx(R.dimen.ieum_token_space_6) + insets.right,
                dimenPx(R.dimen.ieum_token_space_6) + insets.bottom,
            )
            WindowInsetsCompat.CONSUMED
        }
        ViewCompat.requestApplyInsets(rootFrame)
    }

    private fun buildViews() {
        rootFrame = FrameLayout(this).apply {
            setBackgroundColor(tokenColor(R.color.ieum_token_surface))
        }

        // 1. Live camera container
        cameraContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }

        topBar = buildTopBar()
        cameraContainer.addView(topBar)

        previewContainer = buildPreviewContainer()
        cameraContainer.addView(
            previewContainer,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f),
        )

        bottomDock = buildBottomDock()
        cameraContainer.addView(bottomDock)

        // 2. Permission denied view (spec section 5.1)
        permissionContainer = buildPermissionDeniedView()
        permissionContainer.visibility = View.GONE

        rootFrame.addView(cameraContainer)
        rootFrame.addView(permissionContainer)
    }

    private fun buildTopBar(): LinearLayout {
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dimenPx(R.dimen.ieum_token_appbar_h)
            setBackgroundColor(tokenColor(R.color.ieum_token_surface))
        }

        val closeBtn = ImageButton(this).apply {
            setImageResource(R.drawable.ieum_ic_camera_close)
            contentDescription = getString(R.string.ieum_book_camera_close)
            background = pillBackground(
                fillColor = tokenColor(R.color.ieum_token_surface_subtle),
                strokeColor = tokenColor(R.color.ieum_token_border),
                strokeWidthPx = dpToPx(1f),
                radiusPx = dimenPx(R.dimen.ieum_token_radius_control).toFloat(),
            )
            val hit = dimenPx(R.dimen.ieum_token_hit)
            layoutParams = LinearLayout.LayoutParams(hit, hit)
            setOnClickListener {
                finishWithCaptures(explicitCancel = capturedCount.get() == 0)
            }
        }
        bar.addView(closeBtn)

        countText = TextView(this).apply {
            setTextColor(tokenColor(R.color.ieum_token_text_primary))
            setTextSize(TypedValue.COMPLEX_UNIT_PX, dimenPxF(R.dimen.ieum_token_text_title_m))
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        bar.addView(countText)

        doneButton = TextView(this).apply {
            text = getString(R.string.ieum_book_camera_done)
            setTextSize(TypedValue.COMPLEX_UNIT_PX, dimenPxF(R.dimen.ieum_token_text_body_s))
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
            minHeight = dimenPx(R.dimen.ieum_token_hit)
            minWidth = dimenPx(R.dimen.ieum_token_hit)
            setPadding(
                dimenPx(R.dimen.ieum_token_space_4),
                0,
                dimenPx(R.dimen.ieum_token_space_4),
                0,
            )
            setOnClickListener {
                finishWithCaptures(explicitCancel = capturedCount.get() == 0)
            }
        }
        bar.addView(doneButton)

        return bar
    }

    private fun buildPreviewContainer(): FrameLayout {
        val container = FrameLayout(this).apply {
            setBackgroundColor(tokenColor(R.color.ieum_token_camera_canvas))
            isClickable = true
            isFocusable = true
            contentDescription = getString(R.string.ieum_book_camera_shutter)
            setOnClickListener {
                triggerCapture(CaptureTrigger.MANUAL)
            }
        }

        previewView = PreviewView(this).apply {
            scaleType = PreviewView.ScaleType.FIT_CENTER
            implementationMode = PreviewView.ImplementationMode.COMPATIBLE
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }
        container.addView(previewView)

        overlayView = BookCameraOverlayView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }
        container.addView(overlayView)

        guidancePill = TextView(this).apply {
            setTextColor(tokenColor(R.color.ieum_token_text_primary))
            setTextSize(TypedValue.COMPLEX_UNIT_PX, dimenPxF(R.dimen.ieum_token_text_body_s))
            setTypeface(typeface, Typeface.BOLD)
            background = pillBackground(
                fillColor = tokenColor(R.color.ieum_token_surface),
                strokeColor = tokenColor(R.color.ieum_token_border),
                strokeWidthPx = dpToPx(1f),
                radiusPx = dimenPx(R.dimen.ieum_token_radius_full).toFloat(),
            )
            setPadding(
                dimenPx(R.dimen.ieum_token_space_4),
                dimenPx(R.dimen.ieum_token_space_2),
                dimenPx(R.dimen.ieum_token_space_4),
                dimenPx(R.dimen.ieum_token_space_2),
            )
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP or Gravity.CENTER_HORIZONTAL,
            ).apply {
                topMargin = dimenPx(R.dimen.ieum_token_space_3)
                marginStart = dimenPx(R.dimen.ieum_token_space_4)
                marginEnd = dimenPx(R.dimen.ieum_token_space_4)
            }
        }
        container.addView(guidancePill)

        alertBanner = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            background = pillBackground(
                fillColor = tokenColor(R.color.ieum_token_surface),
                strokeColor = tokenColor(R.color.ieum_token_danger),
                strokeWidthPx = dimenPx(R.dimen.ieum_token_selected_ring_w),
                radiusPx = dimenPx(R.dimen.ieum_token_radius_card).toFloat(),
            )
            val pad = dimenPx(R.dimen.ieum_token_space_3)
            setPadding(pad, pad, pad, pad)
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM,
            ).apply {
                val m = dimenPx(R.dimen.ieum_token_space_3)
                setMargins(m, 0, m, m)
            }
        }
        alertTitleText = TextView(this).apply {
            setTextColor(tokenColor(R.color.ieum_token_danger))
            setTextSize(TypedValue.COMPLEX_UNIT_PX, dimenPxF(R.dimen.ieum_token_text_body_s))
            setTypeface(typeface, Typeface.BOLD)
        }
        alertBodyText = TextView(this).apply {
            setTextColor(tokenColor(R.color.ieum_token_text_secondary))
            setTextSize(TypedValue.COMPLEX_UNIT_PX, dimenPxF(R.dimen.ieum_token_text_caption))
        }
        alertBanner.addView(alertTitleText)
        alertBanner.addView(alertBodyText)
        container.addView(alertBanner)

        return container
    }

    private fun buildBottomDock(): LinearLayout {
        val dock = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(tokenColor(R.color.ieum_token_surface))
        }

        // Inline expandable choice strip for multi-option settings (layout, capture mode, interval).
        choiceStripRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        choiceStripScroll = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            visibility = View.GONE
            addView(choiceStripRow)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply {
                bottomMargin = dimenPx(R.dimen.ieum_token_space_2)
            }
        }
        dock.addView(choiceStripScroll)

        // Primary settings chip strip (spec section 5.2).
        val settingsRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        layoutChip = createSettingChip { toggleChoiceStrip(ExpandedChoice.LAYOUT) }
        modeChip = createSettingChip { toggleChoiceStrip(ExpandedChoice.MODE) }
        intervalChip = createSettingChip { toggleChoiceStrip(ExpandedChoice.INTERVAL) }
        fingerChip = createSettingChip {
            expandedChoice = ExpandedChoice.NONE
            settings = settings.copy(fingerRemoval = !settings.fingerRemoval)
            BookCameraPrefs.save(this, settings)
            refreshAllControls()
        }
        orderChip = createSettingChip {
            expandedChoice = ExpandedChoice.NONE
            val nextOrder = if (settings.spreadOrder == BookCameraSettingsState.ORDER_LEFT_FIRST) {
                BookCameraSettingsState.ORDER_RIGHT_FIRST
            } else {
                BookCameraSettingsState.ORDER_LEFT_FIRST
            }
            settings = settings.copy(spreadOrder = nextOrder)
            BookCameraPrefs.save(this, settings)
            refreshAllControls()
        }
        flashChip = createSettingChip {
            expandedChoice = ExpandedChoice.NONE
            settings = settings.copy(flash = !settings.flash)
            // Flash is intentionally never persisted (spec section 5.2).
            applyFlashToCamera(syncUiOnFailure = true)
            refreshAllControls()
        }

        val chips = listOf(layoutChip, modeChip, intervalChip, fingerChip, orderChip, flashChip)
        val chipGap = dimenPx(R.dimen.ieum_token_space_2)
        chips.forEachIndexed { idx, chip ->
            val lp = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            )
            if (idx > 0) lp.marginStart = chipGap
            settingsRow.addView(chip, lp)
        }

        val settingsScroll = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            contentDescription = getString(R.string.ieum_book_camera_settings)
            addView(settingsRow)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply {
                bottomMargin = dimenPx(R.dimen.ieum_token_space_3)
            }
        }
        dock.addView(settingsScroll)

        // Action row: interval Start/Pause/Resume button + central manual shutter button.
        val actionRow = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            )
        }

        intervalActionButton = TextView(this).apply {
            setTextSize(TypedValue.COMPLEX_UNIT_PX, dimenPxF(R.dimen.ieum_token_text_body_s))
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
            minHeight = dimenPx(R.dimen.ieum_token_hit)
            minWidth = dimenPx(R.dimen.ieum_token_hit)
            setPadding(
                dimenPx(R.dimen.ieum_token_space_4),
                0,
                dimenPx(R.dimen.ieum_token_space_4),
                0,
            )
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.START or Gravity.CENTER_VERTICAL,
            )
            setOnClickListener { handleIntervalActionClick() }
        }
        actionRow.addView(intervalActionButton)

        val shutterOuterSize = dpToPx(64f)
        val shutterInnerSize = dpToPx(48f)
        val shutterFrame = FrameLayout(this).apply {
            contentDescription = getString(R.string.ieum_book_camera_shutter)
            isClickable = true
            isFocusable = true
            background = pillBackground(
                fillColor = tokenColor(R.color.ieum_token_surface),
                strokeColor = tokenColor(R.color.ieum_token_primary),
                strokeWidthPx = dpToPx(3f),
                radiusPx = shutterOuterSize.toFloat(),
            )
            layoutParams = FrameLayout.LayoutParams(
                shutterOuterSize,
                shutterOuterSize,
                Gravity.CENTER,
            )
            setOnClickListener {
                triggerCapture(CaptureTrigger.MANUAL)
            }
        }
        val shutterCore = View(this).apply {
            background = pillBackground(
                fillColor = tokenColor(R.color.ieum_token_primary),
                strokeColor = tokenColor(R.color.ieum_token_primary),
                strokeWidthPx = 0,
                radiusPx = shutterInnerSize.toFloat(),
            )
            layoutParams = FrameLayout.LayoutParams(
                shutterInnerSize,
                shutterInnerSize,
                Gravity.CENTER,
            )
        }
        shutterFrame.addView(shutterCore)
        shutterButton = shutterFrame
        actionRow.addView(shutterFrame)

        dock.addView(actionRow)
        return dock
    }

    private fun buildPermissionDeniedView(): LinearLayout {
        val wrapper = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(tokenColor(R.color.ieum_token_surface))
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }

        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dimenPx(R.dimen.ieum_token_appbar_h)
        }
        val closeBtn = ImageButton(this).apply {
            setImageResource(R.drawable.ieum_ic_camera_close)
            contentDescription = getString(R.string.ieum_book_camera_close)
            background = pillBackground(
                fillColor = tokenColor(R.color.ieum_token_surface_subtle),
                strokeColor = tokenColor(R.color.ieum_token_border),
                strokeWidthPx = dpToPx(1f),
                radiusPx = dimenPx(R.dimen.ieum_token_radius_control).toFloat(),
            )
            val hit = dimenPx(R.dimen.ieum_token_hit)
            layoutParams = LinearLayout.LayoutParams(hit, hit)
            setOnClickListener {
                setResult(Activity.RESULT_CANCELED)
                finish()
            }
        }
        header.addView(closeBtn)
        wrapper.addView(header)

        val center = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f,
            )
        }

        val title = TextView(this).apply {
            text = getString(R.string.ieum_book_camera_permission_title)
            setTextColor(tokenColor(R.color.ieum_token_text_primary))
            setTextSize(TypedValue.COMPLEX_UNIT_PX, dimenPxF(R.dimen.ieum_token_text_title_l))
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
        }
        center.addView(title)

        val body = TextView(this).apply {
            text = getString(R.string.ieum_book_camera_permission_body)
            setTextColor(tokenColor(R.color.ieum_token_text_secondary))
            setTextSize(TypedValue.COMPLEX_UNIT_PX, dimenPxF(R.dimen.ieum_token_text_body))
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply {
                topMargin = dimenPx(R.dimen.ieum_token_space_3)
                bottomMargin = dimenPx(R.dimen.ieum_token_space_6)
            }
        }
        center.addView(body)

        val openSettingsBtn = TextView(this).apply {
            text = getString(R.string.ieum_book_camera_open_settings)
            setTextColor(tokenColor(R.color.ieum_token_on_primary))
            setTextSize(TypedValue.COMPLEX_UNIT_PX, dimenPxF(R.dimen.ieum_token_text_body_s))
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
            minHeight = dimenPx(R.dimen.ieum_token_hit)
            background = pillBackground(
                fillColor = tokenColor(R.color.ieum_token_primary),
                strokeColor = tokenColor(R.color.ieum_token_primary),
                strokeWidthPx = 0,
                radiusPx = dimenPx(R.dimen.ieum_token_radius_control).toFloat(),
            )
            setPadding(
                dimenPx(R.dimen.ieum_token_space_5),
                0,
                dimenPx(R.dimen.ieum_token_space_5),
                0,
            )
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply {
                bottomMargin = dimenPx(R.dimen.ieum_token_space_3)
            }
            setOnClickListener { openAppSettings() }
        }
        center.addView(openSettingsBtn)

        val importPhotosBtn = TextView(this).apply {
            text = getString(R.string.ieum_book_camera_import_photos)
            setTextColor(tokenColor(R.color.ieum_token_text_primary))
            setTextSize(TypedValue.COMPLEX_UNIT_PX, dimenPxF(R.dimen.ieum_token_text_body_s))
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
            minHeight = dimenPx(R.dimen.ieum_token_hit)
            background = pillBackground(
                fillColor = tokenColor(R.color.ieum_token_surface_subtle),
                strokeColor = tokenColor(R.color.ieum_token_border),
                strokeWidthPx = dpToPx(1f),
                radiusPx = dimenPx(R.dimen.ieum_token_radius_control).toFloat(),
            )
            setPadding(
                dimenPx(R.dimen.ieum_token_space_5),
                0,
                dimenPx(R.dimen.ieum_token_space_5),
                0,
            )
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            )
            setOnClickListener {
                setResult(RESULT_IMPORT_PHOTOS)
                finish()
            }
        }
        center.addView(importPhotosBtn)

        wrapper.addView(center)
        return wrapper
    }

    private fun openAppSettings() {
        try {
            val intent = Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", packageName, null),
            )
            startActivity(intent)
        } catch (err: Exception) {
            Log.w(SCAN_LOG_TAG, "failed to open app settings", err)
        }
    }

    private fun showPermissionDeniedUi() {
        showingPermissionDenied = true
        stopIntervalCapture()
        cameraProvider?.unbindAll()
        cameraContainer.visibility = View.GONE
        permissionContainer.visibility = View.VISIBLE
    }

    private fun showCameraUiAndStart() {
        showingPermissionDenied = false
        permissionContainer.visibility = View.GONE
        cameraContainer.visibility = View.VISIBLE
        bindCamera()
    }

    private fun bindCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener(
            {
                if (isFinishing || isDestroyed) return@addListener
                try {
                    val provider = future.get()
                    cameraProvider = provider

                    val selector = when {
                        provider.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA) ->
                            CameraSelector.DEFAULT_BACK_CAMERA
                        provider.hasCamera(CameraSelector.DEFAULT_FRONT_CAMERA) ->
                            CameraSelector.DEFAULT_FRONT_CAMERA
                        else -> {
                            showAlertBanner(
                                getString(R.string.ieum_book_camera_init_error),
                                "",
                            )
                            return@addListener
                        }
                    }

                    displayRotation = queryDisplayRotation()
                    val initialRotation = resolveEffectiveTargetRotation()
                    currentTargetRotation = initialRotation

                    val preview = Preview.Builder().build().also {
                        it.surfaceProvider = previewView.surfaceProvider
                    }

                    val captureResolution = ResolutionSelector.Builder()
                        .setResolutionStrategy(
                            ResolutionStrategy(
                                BookCameraTuning.TARGET_CAPTURE_SIZE,
                                ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER,
                            ),
                        )
                        .setResolutionFilter { supportedSizes, _ ->
                            BookCameraTuning.filterCaptureSizes(supportedSizes)
                        }
                        .build()
                    val capture = ImageCapture.Builder()
                        .setCaptureMode(ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY)
                        .setResolutionSelector(captureResolution)
                        .setTargetRotation(initialRotation)
                        .setFlashMode(
                            if (settings.flash) ImageCapture.FLASH_MODE_ON
                            else ImageCapture.FLASH_MODE_OFF,
                        )
                        .build()

                    val analysisResolution = ResolutionSelector.Builder()
                        .setResolutionStrategy(
                            ResolutionStrategy(
                                Size(640, 480),
                                ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER,
                            ),
                        )
                        .build()
                    val analysis = ImageAnalysis.Builder()
                        .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                        .setResolutionSelector(analysisResolution)
                        .setTargetRotation(initialRotation)
                        .build()
                    analysis.setAnalyzer(analysisExecutor) { proxy ->
                        analyzePreviewFrame(proxy)
                    }

                    provider.unbindAll()
                    val camera = provider.bindToLifecycle(this, selector, preview, capture, analysis)
                    boundCamera = camera
                    imageCapture = capture
                    imageAnalysis = analysis
                    applyFlashToCamera(syncUiOnFailure = true)
                } catch (err: Exception) {
                    Log.w(SCAN_LOG_TAG, "failed to bind CameraX use cases", err)
                    showAlertBanner(
                        getString(R.string.ieum_book_camera_init_error),
                        err.message.orEmpty(),
                    )
                }
            },
            ContextCompat.getMainExecutor(this),
        )
    }

    private fun syncTorchOnResume() {
        applyFlashToCamera(syncUiOnFailure = true)
        refreshSettingChips()
    }

    private fun applyFlashToCamera(syncUiOnFailure: Boolean = false) {
        imageCapture?.flashMode = if (settings.flash) {
            ImageCapture.FLASH_MODE_ON
        } else {
            ImageCapture.FLASH_MODE_OFF
        }
        setTorchEnabled(settings.flash, syncUiOnFailure = syncUiOnFailure)
    }

    private fun setTorchEnabled(enabled: Boolean, syncUiOnFailure: Boolean = false) {
        val cam = boundCamera ?: return
        if (!cam.cameraInfo.hasFlashUnit()) {
            if (enabled && syncUiOnFailure) {
                syncFlashStateToActual(false)
            }
            return
        }
        try {
            val future = cam.cameraControl.enableTorch(enabled)
            if (syncUiOnFailure) {
                future.addListener(
                    {
                        try {
                            future.get()
                            val actualOn = cam.cameraInfo.torchState.value == TorchState.ON
                            if (settings.flash != actualOn) {
                                syncFlashStateToActual(actualOn)
                            }
                        } catch (_: Exception) {
                            val actualOn = cam.cameraInfo.torchState.value == TorchState.ON
                            syncFlashStateToActual(actualOn)
                        }
                    },
                    ContextCompat.getMainExecutor(this),
                )
            }
        } catch (_: Exception) {
            if (syncUiOnFailure) {
                syncFlashStateToActual(false)
            }
        }
    }

    private fun syncFlashStateToActual(actualOn: Boolean) {
        if (isFinishing || isDestroyed) return
        if (settings.flash == actualOn) return
        settings = settings.copy(flash = actualOn)
        imageCapture?.flashMode = if (actualOn) {
            ImageCapture.FLASH_MODE_ON
        } else {
            ImageCapture.FLASH_MODE_OFF
        }
        refreshSettingChips()
    }

    private fun analyzePreviewFrame(proxy: androidx.camera.core.ImageProxy) {
        try {
            val nowMs = SystemClock.elapsedRealtime()
            if (nowMs - lastAnalysisMs < ANALYSIS_MIN_INTERVAL_MS) return
            lastAnalysisMs = nowMs

            val cam = boundCamera
            val analysisRotDeg = ((proxy.imageInfo.rotationDegrees % 360) + 360) % 360
            val previewRotDeg = try {
                cam?.cameraInfo?.getSensorRotationDegrees(displayRotation) ?: analysisRotDeg
            } catch (_: Exception) {
                analysisRotDeg
            }
            val cwDelta = ((previewRotDeg - analysisRotDeg) % 360 + 360) % 360

            val rgb = ImageProxyRgbConverter.toUprightRgb(proxy) ?: return
            val layoutHint = when (settings.layout) {
                BookCameraSettingsState.LAYOUT_SINGLE -> ScanEngineNative.LAYOUT_HINT_SINGLE
                BookCameraSettingsState.LAYOUT_SPREAD -> ScanEngineNative.LAYOUT_HINT_SPREAD
                else -> ScanEngineNative.LAYOUT_HINT_AUTO
            }
            val rawJson = ScanEngineNative.detectLivePreviewRgb(
                rgb = rgb.bytes,
                width = rgb.width,
                height = rgb.height,
                layoutHint = layoutHint,
                prevStateJson = lastFrameStateJson,
            )
            val det = ScanEngineJson.parseLivePreview(rawJson) ?: return
            lastFrameStateJson = det.frameStateJson
            latestLiveDetection = det

            var shouldAutoCapture = false
            var candidatePreviewFpJson: String? = null
            if (
                settings.captureMode == BookCameraSettingsState.MODE_PAGE_TURN &&
                !storageBlocked.get() &&
                !isCapturing.get() &&
                !finishRequested.get()
            ) {
                val referenceFpJson = lastCapturedPreviewFingerprintJson ?: lastFingerprintJson
                when (pageTurnTrigger.onFrame(det, nowMs, hasPreviousCapture = referenceFpJson != null)) {
                    PageTurnTrigger.Action.NONE -> Unit
                    PageTurnTrigger.Action.CAPTURE -> {
                        candidatePreviewFpJson = ScanEngineJson.parseFingerprintDataJson(
                            ScanEngineNative.pageFingerprintRgb(rgb.bytes, rgb.width, rgb.height),
                        )
                        shouldAutoCapture = true
                    }
                    PageTurnTrigger.Action.CHECK_DUPLICATE_THEN_CAPTURE -> {
                        val currentPreviewFpJson = ScanEngineJson.parseFingerprintDataJson(
                            ScanEngineNative.pageFingerprintRgb(rgb.bytes, rgb.width, rgb.height),
                        )
                        if (referenceFpJson != null && currentPreviewFpJson != null) {
                            if (
                                pageTurnTrigger.confirmAfterDuplicateCheck(
                                    lastCapturedFpJson = referenceFpJson,
                                    currentPreviewFpJson = currentPreviewFpJson,
                                    nowMs = nowMs,
                                )
                            ) {
                                candidatePreviewFpJson = currentPreviewFpJson
                                shouldAutoCapture = true
                            }
                        }
                    }
                }
            }

            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                overlayView.updateDetection(
                    detectedPages = det.pages,
                    detectedSpine = det.spine,
                    ready = det.guidance == "ready",
                    frameWidth = rgb.width,
                    frameHeight = rgb.height,
                    rotationDeltaDegrees = cwDelta,
                )
                updateGuidanceUi()
                if (shouldAutoCapture) {
                    triggerCapture(CaptureTrigger.AUTO_PAGE_TURN, previewFpJson = candidatePreviewFpJson)
                }
            }
        } catch (err: Throwable) {
            Log.w(SCAN_LOG_TAG, "live preview analysis error", err)
        } finally {
            proxy.close()
        }
    }

    private fun triggerCapture(trigger: CaptureTrigger, previewFpJson: String? = null) {
        if (showingPermissionDenied || isFinishing || isDestroyed || finishRequested.get()) return
        val capture = imageCapture ?: return
        if (!isCapturing.compareAndSet(false, true)) return

        if (!StorageGuard.hasEnoughStorage(incomingDir)) {
            storageBlocked.set(true)
            isCapturing.set(false)
            mainHandler.post {
                stopIntervalCapture()
                showAlertBanner(
                    getString(R.string.ieum_book_camera_low_storage_title),
                    getString(R.string.ieum_book_camera_low_storage_body),
                )
                refreshAllControls()
            }
            return
        }

        if (trigger == CaptureTrigger.MANUAL) {
            pageTurnTrigger.onManualCapture(SystemClock.elapsedRealtime())
        }

        // Ensure ImageCapture uses the latest target rotation right before taking the picture.
        val rotationForShot = resolveEffectiveTargetRotation()
        currentTargetRotation = rotationForShot
        capture.targetRotation = rotationForShot

        val currentSettings = settings
        val liveSnapshot = latestLiveDetection
        val slot = captureWriter.allocateSlot()

        mainHandler.post {
            refreshTopBar()
            performCaptureHaptic()
            overlayView.triggerCaptureFlash()
        }

        val outputOptions = ImageCapture.OutputFileOptions.Builder(slot.tempJpeg).build()
        capture.takePicture(
            outputOptions,
            captureExecutor,
            object : ImageCapture.OnImageSavedCallback {
                override fun onImageSaved(outputFileResults: ImageCapture.OutputFileResults) {
                    try {
                        if (!slot.tempJpeg.isFile || slot.tempJpeg.length() <= 0L) {
                            captureWriter.cleanupTemp(slot)
                            return
                        }

                        // Decode once into a downscaled upright RGB frame for both auto-layout and
                        // duplicate checks instead of decoding the full-resolution JPEG twice.
                        val analysisRgb = CaptureImageDecoder.decodeDownscaledUprightRgb(slot.tempJpeg)

                        // Resolve auto layout into concrete "single" or "spread" per spec section 3 & 5.
                        val (resolvedLayout, splitLine) = resolveLayoutForCapture(
                            analysisRgb = analysisRgb,
                            selectedLayout = currentSettings.layout,
                            liveDetection = liveSnapshot,
                        )

                        // Duplicate badge applies only when this shot was triggered automatically
                        // (page-turn auto or interval auto), not on manual shutter/tap/volume shots.
                        val currentFpJson = if (analysisRgb != null) {
                            ScanEngineJson.parseFingerprintDataJson(
                                ScanEngineNative.pageFingerprintRgb(
                                    analysisRgb.bytes,
                                    analysisRgb.width,
                                    analysisRgb.height,
                                ),
                            )
                        } else {
                            null
                        }
                        val prevFpJson = lastFingerprintJson
                        val isAutoTrigger =
                            trigger == CaptureTrigger.AUTO_PAGE_TURN ||
                                trigger == CaptureTrigger.AUTO_INTERVAL
                        val possibleDuplicate = if (isAutoTrigger && prevFpJson != null && currentFpJson != null) {
                            ScanEngineJson.parseIsPossibleDuplicate(
                                ScanEngineNative.comparePageFingerprints(prevFpJson, currentFpJson),
                            )
                        } else {
                            false
                        }

                        val metaJson = CaptureMetadataBuilder.buildSidecarJson(
                            resolvedLayout = resolvedLayout,
                            split = splitLine,
                            fingerRemoval = currentSettings.fingerRemoval,
                            spreadOrder = currentSettings.spreadOrder,
                            possibleDuplicate = possibleDuplicate,
                        )
                        if (captureWriter.commit(slot, metaJson)) {
                            if (currentFpJson != null) {
                                lastFingerprintJson = currentFpJson
                            }
                            lastCapturedPreviewFingerprintJson =
                                if (trigger == CaptureTrigger.AUTO_PAGE_TURN) previewFpJson else null
                            pageTurnTrigger.onCaptureCommitted(SystemClock.elapsedRealtime())
                            lastFrameStateJson = null
                            capturedCount.set(captureWriter.countCompletedShots())
                            mainHandler.post {
                                if (!isFinishing && !isDestroyed) {
                                    refreshTopBar()
                                    updateGuidanceUi()
                                }
                            }
                        }
                    } catch (err: Throwable) {
                        Log.w(SCAN_LOG_TAG, "failed to finalize captured book page", err)
                        captureWriter.cleanupTemp(slot)
                    } finally {
                        onCaptureSettled()
                    }
                }

                override fun onError(exception: ImageCaptureException) {
                    Log.w(SCAN_LOG_TAG, "CameraX capture failed", exception)
                    captureWriter.cleanupTemp(slot)
                    onCaptureSettled()
                }
            },
        )
    }

    private fun onCaptureSettled() {
        lastFrameStateJson = null
        isCapturing.set(false)
        mainHandler.post {
            val pendingCancel = pendingFinishExplicitCancel
            if (finishRequested.get() && pendingCancel != null) {
                pendingFinishExplicitCancel = null
                completeFinish(pendingCancel)
            } else if (!isFinishing && !isDestroyed) {
                refreshTopBar()
            }
        }
    }

    private fun resolveLayoutForCapture(
        analysisRgb: RgbFrame?,
        selectedLayout: String,
        liveDetection: LivePreviewResult?,
    ): Pair<String, NormalizedSpine?> {
        return when (selectedLayout) {
            BookCameraSettingsState.LAYOUT_SINGLE -> BookCameraSettingsState.LAYOUT_SINGLE to null
            BookCameraSettingsState.LAYOUT_SPREAD ->
                BookCameraSettingsState.LAYOUT_SPREAD to liveDetection?.spine
            else -> {
                val classified = if (analysisRgb != null) {
                    ScanEngineJson.parseClassifyLayout(
                        ScanEngineNative.classifyPageLayoutRgb(
                            analysisRgb.bytes,
                            analysisRgb.width,
                            analysisRgb.height,
                        ),
                    )
                } else {
                    null
                }
                if (classified != null) {
                    classified.layout to classified.spine
                } else {
                    val fallbackLayout = liveDetection?.detectedLayout
                        ?: BookCameraSettingsState.LAYOUT_SPREAD
                    fallbackLayout to liveDetection?.spine
                }
            }
        }
    }

    private fun performCaptureHaptic() {
        val flag = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            HapticFeedbackConstants.CONFIRM
        } else {
            HapticFeedbackConstants.VIRTUAL_KEY
        }
        shutterButton.performHapticFeedback(flag, HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING)
    }

    private fun handleIntervalActionClick() {
        if (storageBlocked.get()) return
        if (!intervalRunning) {
            intervalRunning = true
            intervalPaused = false
            intervalRemainingSec = settings.intervalSec
            mainHandler.removeCallbacks(intervalTickRunnable)
            mainHandler.postDelayed(intervalTickRunnable, 1000L)
        } else if (!intervalPaused) {
            pauseIntervalCapture()
        } else {
            intervalPaused = false
            mainHandler.removeCallbacks(intervalTickRunnable)
            mainHandler.postDelayed(intervalTickRunnable, 1000L)
        }
        refreshAllControls()
    }

    private fun pauseIntervalCapture() {
        intervalPaused = true
        mainHandler.removeCallbacks(intervalTickRunnable)
        refreshAllControls()
    }

    private fun stopIntervalCapture() {
        intervalRunning = false
        intervalPaused = false
        intervalRemainingSec = settings.intervalSec
        mainHandler.removeCallbacks(intervalTickRunnable)
    }

    private fun toggleChoiceStrip(choice: ExpandedChoice) {
        expandedChoice = if (expandedChoice == choice) ExpandedChoice.NONE else choice
        refreshChoiceStrip()
        refreshSettingChips()
    }

    private fun refreshAllControls() {
        refreshTopBar()
        refreshSettingChips()
        refreshChoiceStrip()
        refreshIntervalActionButton()
        updateGuidanceUi()
    }

    private fun refreshTopBar() {
        val count = capturedCount.get()
        countText.text = getString(R.string.ieum_book_camera_captured_count, count)
        val hasShots = count > 0
        val busy = isCapturing.get() || finishRequested.get()
        doneButton.isEnabled = !busy
        doneButton.alpha = if (busy) 0.5f else 1f
        doneButton.setTextColor(
            tokenColor(if (hasShots) R.color.ieum_token_on_primary else R.color.ieum_token_text_primary),
        )
        doneButton.background = pillBackground(
            fillColor = tokenColor(if (hasShots) R.color.ieum_token_primary else R.color.ieum_token_surface_subtle),
            strokeColor = tokenColor(if (hasShots) R.color.ieum_token_primary else R.color.ieum_token_border),
            strokeWidthPx = if (hasShots) 0 else dpToPx(1f),
            radiusPx = dimenPx(R.dimen.ieum_token_radius_control).toFloat(),
        )
    }

    private fun refreshSettingChips() {
        val layoutVal = when (settings.layout) {
            BookCameraSettingsState.LAYOUT_SINGLE -> getString(R.string.ieum_book_camera_layout_single)
            BookCameraSettingsState.LAYOUT_AUTO -> getString(R.string.ieum_book_camera_layout_auto)
            else -> getString(R.string.ieum_book_camera_layout_spread)
        }
        layoutChip.text = layoutVal
        styleChip(layoutChip, selected = expandedChoice == ExpandedChoice.LAYOUT)

        val modeVal = when (settings.captureMode) {
            BookCameraSettingsState.MODE_INTERVAL -> getString(R.string.ieum_book_camera_mode_interval)
            BookCameraSettingsState.MODE_MANUAL -> getString(R.string.ieum_book_camera_mode_manual)
            else -> getString(R.string.ieum_book_camera_mode_page_turn)
        }
        modeChip.text = modeVal
        styleChip(modeChip, selected = expandedChoice == ExpandedChoice.MODE)

        val isInterval = settings.captureMode == BookCameraSettingsState.MODE_INTERVAL
        intervalChip.visibility = if (isInterval) View.VISIBLE else View.GONE
        intervalChip.text = getString(R.string.ieum_book_camera_interval_seconds, settings.intervalSec)
        styleChip(intervalChip, selected = expandedChoice == ExpandedChoice.INTERVAL)

        val fingerLabel = getString(R.string.ieum_book_camera_finger_label)
        val fingerState = getString(
            if (settings.fingerRemoval) R.string.ieum_book_camera_on else R.string.ieum_book_camera_off,
        )
        fingerChip.text = "$fingerLabel: $fingerState"
        styleChip(fingerChip, selected = settings.fingerRemoval)

        val showOrder = settings.layout != BookCameraSettingsState.LAYOUT_SINGLE
        orderChip.visibility = if (showOrder) View.VISIBLE else View.GONE
        orderChip.text = if (settings.spreadOrder == BookCameraSettingsState.ORDER_RIGHT_FIRST) {
            getString(R.string.ieum_book_camera_order_right_first)
        } else {
            getString(R.string.ieum_book_camera_order_left_first)
        }
        styleChip(orderChip, selected = false)

        val flashLabel = getString(R.string.ieum_book_camera_flash_label)
        val flashState = getString(
            if (settings.flash) R.string.ieum_book_camera_on else R.string.ieum_book_camera_off,
        )
        flashChip.text = "$flashLabel: $flashState"
        styleChip(flashChip, selected = settings.flash)
    }

    private fun refreshChoiceStrip() {
        choiceStripRow.removeAllViews()
        if (expandedChoice == ExpandedChoice.NONE) {
            choiceStripScroll.visibility = View.GONE
            return
        }
        choiceStripScroll.visibility = View.VISIBLE
        val gap = dimenPx(R.dimen.ieum_token_space_2)

        fun addChoice(label: String, isSelected: Boolean, onClick: () -> Unit) {
            val chip = createSettingChip(onClick).apply {
                text = label
            }
            styleChip(chip, selected = isSelected)
            val lp = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            )
            if (choiceStripRow.childCount > 0) lp.marginStart = gap
            choiceStripRow.addView(chip, lp)
        }

        when (expandedChoice) {
            ExpandedChoice.LAYOUT -> {
                val options = listOf(
                    BookCameraSettingsState.LAYOUT_SINGLE to getString(R.string.ieum_book_camera_layout_single),
                    BookCameraSettingsState.LAYOUT_SPREAD to getString(R.string.ieum_book_camera_layout_spread),
                    BookCameraSettingsState.LAYOUT_AUTO to getString(R.string.ieum_book_camera_layout_auto),
                )
                for ((value, label) in options) {
                    addChoice(label, settings.layout == value) {
                        settings = settings.copy(layout = value)
                        BookCameraPrefs.save(this, settings)
                        expandedChoice = ExpandedChoice.NONE
                        refreshAllControls()
                    }
                }
            }

            ExpandedChoice.MODE -> {
                val options = listOf(
                    BookCameraSettingsState.MODE_PAGE_TURN to getString(R.string.ieum_book_camera_mode_page_turn),
                    BookCameraSettingsState.MODE_INTERVAL to getString(R.string.ieum_book_camera_mode_interval),
                    BookCameraSettingsState.MODE_MANUAL to getString(R.string.ieum_book_camera_mode_manual),
                )
                for ((value, label) in options) {
                    addChoice(label, settings.captureMode == value) {
                        stopIntervalCapture()
                        pageTurnTrigger.reset()
                        settings = settings.copy(captureMode = value)
                        BookCameraPrefs.save(this, settings)
                        expandedChoice = ExpandedChoice.NONE
                        refreshAllControls()
                    }
                }
            }

            ExpandedChoice.INTERVAL -> {
                for (sec in BookCameraSettingsState.INTERVAL_OPTIONS) {
                    addChoice(
                        getString(R.string.ieum_book_camera_interval_seconds, sec),
                        settings.intervalSec == sec,
                    ) {
                        settings = settings.copy(intervalSec = sec)
                        intervalRemainingSec = sec
                        BookCameraPrefs.save(this, settings)
                        expandedChoice = ExpandedChoice.NONE
                        refreshAllControls()
                    }
                }
            }

            ExpandedChoice.NONE -> Unit
        }
    }

    private fun refreshIntervalActionButton() {
        val show = settings.captureMode == BookCameraSettingsState.MODE_INTERVAL
        intervalActionButton.visibility = if (show) View.VISIBLE else View.INVISIBLE
        if (!show) return

        val labelRes = when {
            !intervalRunning -> R.string.ieum_book_camera_interval_start
            intervalPaused -> R.string.ieum_book_camera_interval_resume
            else -> R.string.ieum_book_camera_interval_pause
        }
        intervalActionButton.text = getString(labelRes)
        val active = intervalRunning && !intervalPaused
        intervalActionButton.setTextColor(
            tokenColor(if (active) R.color.ieum_token_text_primary else R.color.ieum_token_on_primary),
        )
        intervalActionButton.background = pillBackground(
            fillColor = tokenColor(if (active) R.color.ieum_token_selected_bg else R.color.ieum_token_primary),
            strokeColor = tokenColor(if (active) R.color.ieum_token_accent else R.color.ieum_token_primary),
            strokeWidthPx = if (active) dimenPx(R.dimen.ieum_token_selected_ring_w) else 0,
            radiusPx = dimenPx(R.dimen.ieum_token_radius_control).toFloat(),
        )
    }

    private fun updateGuidanceUi() {
        if (settings.captureMode == BookCameraSettingsState.MODE_INTERVAL && intervalRunning && !intervalPaused) {
            guidancePill.text = getString(R.string.ieum_book_camera_interval_countdown, intervalRemainingSec)
            guidancePill.visibility = View.VISIBLE
            return
        }
        val det = latestLiveDetection
        val textRes = when {
            settings.captureMode == BookCameraSettingsState.MODE_PAGE_TURN && pageTurnTrigger.isWaitingForTurn() ->
                R.string.ieum_book_camera_guide_turn_page
            det == null || det.guidance == "no-page" -> R.string.ieum_book_camera_guide_place_book
            det.guidance == "move-farther" -> R.string.ieum_book_camera_guide_move_farther
            det.guidance == "move-closer" -> R.string.ieum_book_camera_guide_move_closer
            det.guidance == "hold-steady" -> R.string.ieum_book_camera_guide_hold_steady
            det.guidance == "ready" -> R.string.ieum_book_camera_guide_ready
            else -> R.string.ieum_book_camera_guide_place_book
        }
        guidancePill.text = getString(textRes)
        guidancePill.visibility = View.VISIBLE
    }

    private fun showAlertBanner(title: String, body: String) {
        alertTitleText.text = title
        alertBodyText.text = body
        alertBodyText.visibility = if (body.isBlank()) View.GONE else View.VISIBLE
        alertBanner.visibility = View.VISIBLE
    }

    private fun createSettingChip(onClick: () -> Unit): TextView {
        return TextView(this).apply {
            setTextSize(TypedValue.COMPLEX_UNIT_PX, dimenPxF(R.dimen.ieum_token_text_body_s))
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
            minHeight = dimenPx(R.dimen.ieum_token_hit)
            setPadding(
                dimenPx(R.dimen.ieum_token_space_3),
                dimenPx(R.dimen.ieum_token_space_2),
                dimenPx(R.dimen.ieum_token_space_3),
                dimenPx(R.dimen.ieum_token_space_2),
            )
            setOnClickListener { onClick() }
        }
    }

    private fun styleChip(chip: TextView, selected: Boolean) {
        chip.setTextColor(tokenColor(R.color.ieum_token_text_primary))
        chip.background = pillBackground(
            fillColor = tokenColor(
                if (selected) R.color.ieum_token_selected_bg else R.color.ieum_token_surface_subtle,
            ),
            strokeColor = tokenColor(
                if (selected) R.color.ieum_token_accent else R.color.ieum_token_border,
            ),
            strokeWidthPx = if (selected) {
                dimenPx(R.dimen.ieum_token_selected_ring_w)
            } else {
                dpToPx(1f)
            },
            radiusPx = dimenPx(R.dimen.ieum_token_radius_control).toFloat(),
        )
    }

    private fun pillBackground(
        fillColor: Int,
        strokeColor: Int,
        strokeWidthPx: Int,
        radiusPx: Float,
    ): GradientDrawable {
        return GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = radiusPx
            setColor(fillColor)
            if (strokeWidthPx > 0) {
                setStroke(strokeWidthPx, strokeColor)
            }
        }
    }

    private fun finishWithCaptures(explicitCancel: Boolean) {
        if (!finishRequested.compareAndSet(false, true)) return
        stopIntervalCapture()
        if (isCapturing.get()) {
            // Wait for the in-flight capture and atomic sidecar commit to complete before finishing.
            pendingFinishExplicitCancel = explicitCancel
            refreshTopBar()
            return
        }
        completeFinish(explicitCancel)
    }

    private fun completeFinish(explicitCancel: Boolean) {
        if (isFinishing || isDestroyed) return
        val count = captureWriter.countCompletedShots()
        capturedCount.set(count)
        val data = Intent().apply {
            putExtra(EXTRA_CAPTURED_COUNT, count)
            putExtra(EXTRA_CANCELLED, if (count > 0) false else explicitCancel)
        }
        setResult(Activity.RESULT_OK, data)
        finish()
    }

    private fun tokenColor(resId: Int): Int = ContextCompat.getColor(this, resId)

    private fun dimenPx(resId: Int): Int = resources.getDimensionPixelSize(resId)

    private fun dimenPxF(resId: Int): Float = resources.getDimension(resId)

    private fun dpToPx(dp: Float): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, dp, resources.displayMetrics).toInt()
}
