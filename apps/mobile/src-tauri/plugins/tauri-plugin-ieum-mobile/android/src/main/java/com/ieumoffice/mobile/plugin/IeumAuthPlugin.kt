package com.ieumoffice.mobile.plugin

import android.app.Activity
import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.browser.customtabs.CustomTabsIntent
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.security.KeyStore
import java.security.KeyStoreException
import java.security.ProviderException
import java.security.SecureRandom
import java.security.UnrecoverableKeyException
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@InvokeArg
class LaunchAuthArgs {
    var authUrl: String = ""
    var callbackScheme: String = "ieumoffice"
}

@InvokeArg
class SealArgs {
    var plaintextBase64: String = ""
}

@InvokeArg
class UnsealArgs {
    var ciphertextBase64: String = ""
}

/**
 * Android Keystore AES-256-GCM sealing and Chrome Custom Tabs OAuth browser launcher.
 */
@TauriPlugin
class IeumAuthPlugin(private val activity: Activity) : Plugin(activity) {
    companion object {
        private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
        private const val KEY_ALIAS = "com.ieumoffice.mobile.vault.master"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val GCM_TAG_BITS = 128
        private const val IV_BYTES = 12
        private const val PREFS_NAME = "com.ieumoffice.mobile.vault"
        private const val PREF_WRAPPED_MASTER = "wrapped_master_v1"

        /** Serializes master key fetch, creation and regeneration across all calls. */
        private val MASTER_LOCK = Any()

        /** True when the failure comes from the platform Keystore rather than the input. */
        private fun isKeystoreError(err: Throwable): Boolean {
            var cur: Throwable? = err
            while (cur != null) {
                if (cur is KeyStoreException || cur is ProviderException || cur is UnrecoverableKeyException) {
                    return true
                }
                cur = cur.cause
            }
            return false
        }
    }

    @Command
    fun getOrCreateMasterKey(invoke: Invoke) {
        val masterBytes: ByteArray = try {
            synchronized(MASTER_LOCK) { loadOrCreateMasterLocked() }
        } catch (err: Exception) {
            // Transient: nothing has been deleted on this path.
            invoke.reject("KEYSTORE_UNAVAILABLE: ${err.message}")
            return
        }
        invoke.resolve(JSObject().apply {
            put("keyBase64", Base64.encodeToString(masterBytes, Base64.NO_WRAP))
        })
    }

    /**
     * Must be called while holding [MASTER_LOCK].
     *
     * Permanent mismatches (wrapped value present but the Keystore alias is gone, or the
     * alias exists but unwrapping fails with an authentication tag error) discard the
     * wrapped value and alias and regenerate. Any other exception propagates unchanged
     * so the caller reports it as transient without deleting anything.
     */
    private fun loadOrCreateMasterLocked(): ByteArray {
        val prefs = activity.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val existing = prefs.getString(PREF_WRAPPED_MASTER, null)
            ?: return createAndStoreMaster(prefs)

        val ks = loadKeyStore()
        // Check the alias before any unwrap so a missing key is never silently recreated
        // and then used to unwrap a value it cannot open.
        if (!ks.containsAlias(KEY_ALIAS)) {
            removeWrappedMaster(prefs)
            return createAndStoreMaster(prefs)
        }
        val entry = ks.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry
            ?: throw KeyStoreException("Keystore alias is not a secret key entry")

        return try {
            unsealWithKey(Base64.decode(existing, Base64.DEFAULT), entry.secretKey)
        } catch (err: AEADBadTagException) {
            removeWrappedMaster(prefs)
            ks.deleteEntry(KEY_ALIAS)
            createAndStoreMaster(prefs)
        }
    }

    private fun createAndStoreMaster(prefs: SharedPreferences): ByteArray {
        val fresh = ByteArray(32).also { SecureRandom().nextBytes(it) }
        val wrapped = sealRaw(fresh)
        val stored = prefs.edit()
            .putString(PREF_WRAPPED_MASTER, Base64.encodeToString(wrapped, Base64.NO_WRAP))
            .commit()
        if (!stored) {
            throw IllegalStateException("failed to persist wrapped master key")
        }
        return fresh
    }

    private fun removeWrappedMaster(prefs: SharedPreferences) {
        if (!prefs.edit().remove(PREF_WRAPPED_MASTER).commit()) {
            throw IllegalStateException("failed to remove wrapped master key")
        }
    }

    @Command
    fun launchAuthBrowser(invoke: Invoke) {
        val args = invoke.parseArgs(LaunchAuthArgs::class.java)
        val uri = Uri.parse(args.authUrl)
        if (uri.scheme != "https") {
            invoke.reject("INVALID_ARGUMENT: auth URL must use https")
            return
        }
        try {
            val customTabs = CustomTabsIntent.Builder().build()
            customTabs.launchUrl(activity, uri)
            invoke.resolve(JSObject().apply { put("ok", true) })
        } catch (err: Exception) {
            invoke.reject("INTERNAL_ERROR: ${err.message}")
        }
    }

    @Command
    fun sealSecret(invoke: Invoke) {
        val args = invoke.parseArgs(SealArgs::class.java)
        try {
            val plaintext = Base64.decode(args.plaintextBase64, Base64.DEFAULT)
            val combined = sealRaw(plaintext)
            invoke.resolve(JSObject().apply {
                put("ciphertextBase64", Base64.encodeToString(combined, Base64.NO_WRAP))
            })
        } catch (err: Exception) {
            invoke.reject(keystoreAwareError(err))
        }
    }

    @Command
    fun unsealSecret(invoke: Invoke) {
        val args = invoke.parseArgs(UnsealArgs::class.java)
        try {
            val combined = Base64.decode(args.ciphertextBase64, Base64.DEFAULT)
            val plaintext = unsealRaw(combined)
            invoke.resolve(JSObject().apply {
                put("plaintextBase64", Base64.encodeToString(plaintext, Base64.NO_WRAP))
            })
        } catch (err: Exception) {
            invoke.reject(keystoreAwareError(err))
        }
    }

    private fun sealRaw(plaintext: ByteArray): ByteArray {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateSecretKey())
        val iv = cipher.iv
        val encrypted = cipher.doFinal(plaintext)
        val combined = ByteArray(iv.size + encrypted.size)
        System.arraycopy(iv, 0, combined, 0, iv.size)
        System.arraycopy(encrypted, 0, combined, iv.size, encrypted.size)
        return combined
    }

    private fun unsealRaw(combined: ByteArray): ByteArray = unsealWithKey(combined, getOrCreateSecretKey())

    private fun unsealWithKey(combined: ByteArray, key: SecretKey): ByteArray {
        if (combined.size <= IV_BYTES) {
            throw IllegalArgumentException("malformed ciphertext")
        }
        val iv = combined.copyOfRange(0, IV_BYTES)
        val payload = combined.copyOfRange(IV_BYTES, combined.size)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(GCM_TAG_BITS, iv))
        return cipher.doFinal(payload)
    }

    private fun keystoreAwareError(err: Exception): String =
        if (isKeystoreError(err)) "KEYSTORE_UNAVAILABLE: ${err.message}" else "INTERNAL_ERROR: ${err.message}"

    private fun loadKeyStore(): KeyStore = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }

    // Shares MASTER_LOCK (reentrant) so seal/unseal cannot create the alias while the
    // master key path is regenerating it.
    private fun getOrCreateSecretKey(): SecretKey = synchronized(MASTER_LOCK) {
        val ks = loadKeyStore()
        val existing = ks.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry
        if (existing != null) return@synchronized existing.secretKey

        val keyGen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER)
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        keyGen.init(spec)
        keyGen.generateKey()
    }
}
