package app.gooqi.micservice

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Thin JS bridge over MicForegroundService. Two functions, no state — the service
 * itself is the state.
 */
class MicServiceModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MicService")

    Function("start") {
      MicForegroundService.start(appContext.reactContext!!.applicationContext)
    }

    Function("stop") {
      MicForegroundService.stop(appContext.reactContext!!.applicationContext)
    }
  }
}
