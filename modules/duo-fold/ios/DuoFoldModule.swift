import ExpoModulesCore
import UIKit

public class DuoFoldModule: Module {
  private var interaction: AnyObject?
  private var traitRegistration: AnyObject?
  private weak var attachedView: UIView?
  private var lastStatus: String = "unsupported"
  private var lastAngle: Double = .pi

  public func definition() -> ModuleDefinition {
    Name("DuoFold")

    Events("onFoldChange")

    Function("getFoldState") { () -> [String: Any] in
      return self.readStateSync()
    }

    OnStartObserving {
      DispatchQueue.main.async {
        self.attachIfPossible()
      }
    }

    OnStopObserving {
      DispatchQueue.main.async {
        self.detach()
      }
    }
  }

  private func activeRootView() -> UIView? {
    for scene in UIApplication.shared.connectedScenes {
      guard let windowScene = scene as? UIWindowScene,
            windowScene.activationState == .foregroundActive || windowScene.activationState == .foregroundInactive
      else { continue }
      if let window = windowScene.windows.first(where: { $0.isKeyWindow }) ?? windowScene.windows.first {
        return window.rootViewController?.view ?? window
      }
    }
    return nil
  }

  private func readStateSync() -> [String: Any] {
    if Thread.isMainThread {
      return MainActor.assumeIsolated { self.buildPayload() }
    }
    return DispatchQueue.main.sync {
      MainActor.assumeIsolated { self.buildPayload() }
    }
  }

  @MainActor
  private func buildPayload() -> [String: Any] {
    guard #available(iOS 27.1, *), let view = activeRootView() else {
      return [
        "isSupported": false,
        "status": "unsupported",
        "angle": Double.pi,
        "verticalBarEdge": "unspecified",
        "division": NSNull(),
        "occlusions": [],
      ]
    }

    let regions = view.reservedRegions(kind: .division, options: [.includeInactive])
    let divisionPayload: Any
    if let region = regions.first {
      let frame = region.frame
      divisionPayload = [
        "x": Double(frame.origin.x),
        "y": Double(frame.origin.y),
        "width": Double(frame.size.width),
        "height": Double(frame.size.height),
        "isActive": region.isActive,
      ]
    } else {
      divisionPayload = NSNull()
    }

    let occlusionRegions = view.reservedRegions(kind: .occlusion)
    let occlusionsPayload: [[String: Any]] = occlusionRegions.map { region in
      let frame = region.frame
      return [
        "x": Double(frame.origin.x),
        "y": Double(frame.origin.y),
        "width": Double(frame.size.width),
        "height": Double(frame.size.height),
        "isActive": region.isActive,
      ]
    }

    let edgeString: String
    switch view.traitCollection.verticalBarEdge {
    case .leading:
      edgeString = "leading"
    case .trailing:
      edgeString = "trailing"
    default:
      edgeString = "unspecified"
    }

    return [
      "isSupported": !regions.isEmpty || !occlusionRegions.isEmpty || lastStatus != "unsupported",
      "status": lastStatus,
      "angle": lastAngle,
      "verticalBarEdge": edgeString,
      "division": divisionPayload,
      "occlusions": occlusionsPayload,
    ]
  }

  @MainActor
  private func attachIfPossible() {
    guard #available(iOS 27.1, *), let view = activeRootView() else { return }
    if attachedView === view, interaction != nil { return }
    detach()

    let hingeInteraction = UIHingeInteraction { [weak self] _, update in
      guard let self else { return }
      if let hinge = update.hinge {
        self.lastAngle = Double(hinge.angle)
        switch hinge.status {
        case .closed:
          self.lastStatus = "closed"
        case .partiallyOpen:
          self.lastStatus = "partiallyOpen"
        case .fullyOpen:
          self.lastStatus = "fullyOpen"
        case .unknown:
          break
        @unknown default:
          break
        }
      } else {
        self.lastStatus = "unsupported"
      }
      self.sendEvent("onFoldChange", self.buildPayload())
    }

    view.addInteraction(hingeInteraction)
    self.interaction = hingeInteraction
    self.attachedView = view

    self.traitRegistration = view.registerForTraitChanges(
      UITraitCollection.systemTraitsAffectingVerticalBarEdge
    ) { [weak self] (_: UIView, _: UITraitCollection) in
      guard let self else { return }
      self.sendEvent("onFoldChange", self.buildPayload())
    }

    self.sendEvent("onFoldChange", self.buildPayload())
  }

  @MainActor
  private func detach() {
    if #available(iOS 27.1, *),
       let view = attachedView,
       let hingeInteraction = interaction as? UIHingeInteraction {
      view.removeInteraction(hingeInteraction)
    }
    if #available(iOS 27.1, *),
       let reg = traitRegistration as? UITraitChangeRegistration,
       let view = attachedView {
      view.unregisterForTraitChanges(reg)
    }
    traitRegistration = nil
    interaction = nil
    attachedView = nil
  }
}
