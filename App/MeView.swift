import AberaCore
import SwiftUI

/// Who is signed in, Apple Health for Neb, and Sign out.
struct MeView: View {
    @Bindable var model: AppModel

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    LabeledContent("Signed in as", value: model.session?.name ?? "")
                        .accessibilityIdentifier("signed-in-as")
                }
                if model.isOwner {
                    Section {
                        Button {
                            Task { await model.sendWeights() }
                        } label: {
                            Sending(title: "Send weigh-ins now", sending: model.sendingWeights)
                        }
                        .disabled(model.sendingWeights)
                        .accessibilityValue(model.sendingWeights ? "Sending" : "")
                        .accessibilityIdentifier("send-weights")
                        if let status = model.weightStatus {
                            Text(status).font(.footnote).accessibilityIdentifier("weight-status")
                        }
                        if let sent = model.weightsSentAt {
                            Text("Last upload \(DayText.stamp(sent))")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                                .accessibilityIdentifier("weights-sent-at")
                        }
                    } header: {
                        Text("Apple Health")
                    } footer: {
                        Text(
                            "Lose It writes your weigh-ins to Apple Health. This phone sends the last 30 days to abera.tech/fitness each time the app opens, when a new one is added, and about twice a day in the background. Background App Refresh must be on for aberaTech."
                        )
                    }
                }
                Section {
                    Button("Sign out", role: .destructive) { Task { await model.signOut() } }
                        .accessibilityIdentifier("sign-out")
                }
            }
            .navigationTitle("Me")
        }
    }
}
