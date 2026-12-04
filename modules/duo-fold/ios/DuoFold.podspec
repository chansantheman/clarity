Pod::Spec.new do |s|
  s.name           = 'DuoFold'
  s.version        = '1.0.0'
  s.summary        = 'iOS 27.1+ iPhone Duo fold reserved regions and hinge interaction bridge'
  s.description    = 'Exposes UIView.reservedRegions(kind: .division) and UIHingeInteraction to React Native.'
  s.author         = 'Discipleship Tech'
  s.homepage       = 'https://discipleshiptech.com'
  s.platforms      = { :ios => '16.4' }
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = '**/*.swift'
end
